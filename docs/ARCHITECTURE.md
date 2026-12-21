# Aster architecture

## Current build

The current implementation is a local-first Discord Gateway application using Node.js 22.13+ and discord.js v14. It includes the Gateway client, shared Discord service operations, loopback dashboard/API, MCP stdio adapter, SQLite-backed Memory, access policies and native Companion clients. The earlier sections describing an initial shell and intended future flow are historical design context, not a complete description of the current runtime.

- Discord Gateway receives events.
- Slash command handler responds to `/aster ping` and `/aster about`.
- Configuration is loaded from environment variables.
- Member allowlists are retired: Aster serves all members of every joined server, while local administration (Companion, Memory management, Code) is owner-only.
- The four-role intelligence architecture (Flash, Specialist, Companion and Fallback) is registered. A free-only OpenRouter adapter and persistent local request ledger are available; live model calls require an API key, explicit external-processing consent and `AI_ENABLED=true`.
- SQLite-backed Memory, conversation archives, context visibility controls, the local MCP tool registry and autonomous Discord action execution (after live permission/hierarchy checks, no approval prompt) are connected to the agent runtime.
- Companion Chat uses the authenticated local API, retains up to 1,000 messages per conversation and refuses to save orphaned user messages when the model runtime is unavailable.

## Intended future flow

```text
Discord Gateway / Interactions
            |
            v
      Event Router
            |
            v
    Access & Policy Layer
            |
            v
      Context Builder
            |
            v
   Provider Adapter Interface
            |
            v
   Response Policy / Validator
            |
            v
       Discord Reply

      Memory / Event Store
         ^         |
         +---------+
```

## Social awareness and server administration

The optional social-awareness cache is separate from durable Memory. Presence/activity metadata is collected only when `DISCORD_PRESENCE_INTENT=true` and the privileged Presence Intent is enabled in the Discord Developer Portal. Typing indicators are retained in memory for ten seconds and never include message content. The cache is bounded and expires presence records after one hour and removes members when they leave; results are explicitly partial and are not a complete member directory.

Read-only server inspection exposes invite and webhook metadata only after checking the bot's current Manage Server or Manage Webhooks permission. Webhook tokens are never returned. Channel and role reordering uses the same owner-approved structural-action path as other high-impact server changes and rechecks live permissions and role hierarchy.

## Component responsibilities

### Event router
Normalises Discord events, identifies the user/server/channel, and decides which workflow should handle the event. Start with explicit slash commands and mentions. Do not enable broad unsolicited responses by default.

### Access and policy
Member allowlists are retired. Aster serves all members of joined servers;
owner-only surfaces (Companion administration, Memory management, Code
workspace) check the configured owner, and the Muse gateway is locked to its
single paired server. Discord writes re-check live bot permissions and role
hierarchy at execution time.

### Context builder
Selects only context relevant to the current user, channel, and task. It must not mix private DMs, public server conversations, GM-only notes, or unrelated campaigns.

### Provider adapter
Defines a stable interface independent of any single model vendor. A mock implementation must remain available for local development and tests. A real provider is not activated until cost, privacy, and usage limits are approved.

### Memory
Separate short-term message context from durable summaries and structured records. Add persistence only with clear retention, deletion, backup, and access rules.

## Inter-agent communication

If other independent agents are added, use a shared inbox or message bus with sender identity, recipient, purpose, timestamps, and permissions. Do not assume Discord bot-to-bot DMs are a reliable internal protocol. Each agent should retain its own role and attribution.

## Deployment shape

The Gateway client requires a running process and an outbound connection to Discord. A host that sleeps or stops background workers is not suitable for dependable always-on behaviour. Verify the current terms of any free host before selecting it.


## Local control dashboard

The local control dashboard is served by a small Node.js HTTP server in the same process as the Discord Gateway client.

- Bind only to the IPv4 loopback interface (127.0.0.1); never expose it to a LAN or public host by default.
- Serve a separate HTML, CSS, and JavaScript client with a restrictive Content Security Policy.
- Inject a random per-process bearer token into the local dashboard page; require it for API calls.
- Reject non-loopback Host headers and cross-origin message actions.
- Rate-limit write actions and enforce JSON request bodies and Discord's message length limit.
- Restrict channel discovery and all send/reply operations to ALLOWED_GUILD_IDS.
- Disable automatic Discord mentions in dashboard and terminal sends.
- Keep recent message activity in memory only. Do not persist message bodies until retention, privacy, export, and deletion behaviour have been explicitly agreed.
- Use Node's built-in test runner to verify access controls and message routing without a live Discord token.
- Provide an authenticated diagnostics endpoint containing operational counts and runtime metrics only; exclude message bodies, Discord identifiers, and credentials.
- Keep the diagnostics download optional and generated on demand in the browser; do not persist reports automatically.


## Termux process management

The optional scripts under scripts/ provide a local Termux process manager, Termux:Widget shortcuts, and a Termux:Boot installer. The process manager stores a PID file under ~/.local/state/aster and writes runtime logs under logs/aster.log. The boot installer is opt-in; it is never installed automatically. It acquires a Termux wake lock while Aster is running, which can increase battery consumption. The service manager and manual npm start workflow must not be used simultaneously.

## Android Companion app

The Android app under `android-floating/` is the primary on-device control surface. Its native eight-tab Companion provides Home, Chat, Activity, Tools, Devices, Work, Code and Settings, with Termux controls, notification setup, device status, diagnostics, shortcuts, theme preferences and dashboard access. It contains no Discord credentials. Signed release APKs are built through GitHub Actions after one-time signing setup; they are personal installs, not Play Store releases.

The optional floating overlay, its foreground service, launcher entry and display-over-other-apps permission were removed in 1.2.16. The normal Companion app remains.

Connect alerts use the authenticated Companion polling endpoints on the local dashboard service (`/api/companion/events` and `/api/companion/health`). A separate optional Android notification-listener integration may use the legacy loopback bridge on `127.0.0.1:8789`; it is not required for Discord alert polling. Android notification permission and notification-listener access are distinct settings.

## Aster 0.9.7 service boundaries and future API/MCP integrations

The current code has two standalone adapters under `src/services/`:

- `native-notification-bridge.js` accepts a narrow title/body/event-id contract and does not import Discord.js. It authenticates to the Android Companion listener over loopback.
- `discord-service.js` provides shared, permission-enforcing Discord operations for the local dashboard and terminal. It re-fetches the target channel and checks that Aster has joined the server and holds the effective bot permissions immediately before writes.

The current flow is:

`Discord Gateway / dashboard / terminal → shared application services → joined-server + live permission checks → Discord.js adapter → Discord API`

The service boundary is intentionally local and narrow. It currently covers message sends/replies, message edits authored by Aster, and reactions. Forum/thread management and metadata reads still have route-specific implementations and can be migrated incrementally.

Every write must re-check that Aster has joined the target server and the bot's current Discord permissions at execution time. Dashboard authentication and owner-only access-control checks remain separate. Never trust an AI instruction, tool schema, or UI-hidden button as authorization.

Security requirements for any future API/MCP transport:

- Do not expose the Discord bot token, Companion bearer token, or dashboard session token to a model or MCP client.
- Keep the notification bridge bound to `127.0.0.1`; never expose port 8789 to the LAN or internet.
- Authenticate remote callers independently, apply per-user scopes and rate limits, and route them through the same permission-checked services.
- Keep message content out of persistent storage by default. If memory/history is introduced, define retention, export, and deletion behaviour first.
- Keep the provider at `mock` until the user deliberately chooses and configures a provider. No model calls or paid services are part of 0.9.8.

No remote API or MCP server is being added in 0.9.8. The local service layer is a foundation only; any remote transport still requires independent authentication, narrow scopes, rate limits, and explicit user approval.


## Aster 1.3.4.2 Code workspace

The Code workspace is a separate directory under the local application data folder (`data/code-workspace`), outside the Memory store. Its approval journal is stored separately at `data/code-approvals.json`. It is not a general filesystem browser and does not expose arbitrary shell access.

- The AI receives narrow tools to list and read workspace files and to propose create, edit, delete or run operations.
- Every mutation and every execution is stored as a durable, expiring owner-approval request. Nothing changes or runs when the AI merely proposes it.
- The Android Companion combines Tasks and Approvals in Work; Code is a separate tab for file listing, viewing, editing and requesting actions.
- File names are flat (no directories), extensions are allowlisted, symlinks are rejected, file size is bounded, and files are written atomically with owner-only permissions.
- JavaScript execution runs from an immutable read-only snapshot of the complete Code workspace (2 MiB total cap) and is available only when Node.js 25+ provides network-denying permission controls. Execution has a short timeout, bounded output, no granted child-process permission and no access to files outside that snapshot. The Node permission model is a defence-in-depth seat belt, not a hardened sandbox against deliberately malicious programs; the owner must inspect the exact source before approving it.
- Python files may be created, read and edited. The default local backend remains fail-closed Linux Bubblewrap + prlimit: the immutable Code snapshot and Python runtime are read-only, temporary/output mounts are bounded, the host home is hidden, and network namespaces must pass a live probe. Android/Termux may opt into the separate remote Piston-compatible backend only by configuring an HTTPS endpoint and setting ASTER_PYTHON_REMOTE_CONSENT=true. Remote mode uploads the approved immutable workspace snapshot to that endpoint; Aster names the host in the approval preview, bounds the request and response, and imports generated output only through separate owner approvals. The remote provider's isolation, network policy and data retention are not independently verified by Aster, so this is explicitly external processing rather than an equivalent local sandbox. No automatic fallback or provider is enabled by default. Other text/data formats are not executable.
- The optional fifth Code model is not enabled; the existing Specialist role drafts code and uses the same proposal/approval path.


## Aster 1.3.4.3 Discord delivery and history reliability

The delivery scheduler is a separate durable service backed by data/discord-deliveries.json. It accepts only proposals for allowlisted Discord channels and only sends after the configured owner approves them in Companion. A proposal contains either a bounded text message or one named Code workspace attachment; file attachments are re-hashed at send time and are rejected if the approved content changed.

- Immediate, scheduled (maximum 30 days), one-shot opener and next-restart opener modes share the same approval path. A restart-armed opener stays dormant until the next process start, then posts once after Gateway readiness.
- The scheduler records a persistent state transition before attempting a Discord send. A crash while status is sending is restored as delivery-unknown and is never retried automatically, because Discord may already have accepted the message.
- Successful sends record the Discord message ID, URL, timestamp and delay from the scheduled target. Idempotency keys prevent duplicate proposal creation.
- A one-shot opener posts one message and enters awaiting-reply. The first human message in that channel marks it replied; otherwise the entry closes after its reply window. It does not create a repeating task or hidden follow-up queue.
- Approved pending deliveries can be cancelled or rescheduled. An offline Gateway leaves a scheduled delivery waiting; invalid destinations fail visibly. An owner can explicitly resolve an uncertain send as sent or not sent after checking Discord; no automatic retry occurs.
- The Companion Work tab exposes the outbox and approval controls. The AI can propose a delivery and read its status, but cannot approve it.

Historian reconciliation is explicitly source-aware. The timeline endpoint can fetch up to the latest 100 live messages for one allowlisted channel, merge them with captured revisions, deduplicate by Discord message ID and sort by event time. Live search similarly combines the archive with a bounded recent-channel fetch. JSON, CSV and Markdown exports are available. Gateway disconnect, resume, clean process stop, new connection and unclean restart events produce interruption windows; uncertain boundaries are described as possible gaps, never reconstructed as fact.

The API and tool surface adds discord.delivery.propose, discord.delivery.status, discord.messages.search_live, memory.timeline.reconcile and memory.export. Live history access requires View Channel and Read Message History permissions. Delivery proposal creation is idempotent; approval and cancellation remain owner-only.

## Aster 1.2.0 agent architecture foundations

The 1.2.0 foundation separates four responsibilities:

1. **Identity and policy** — protected Core instructions, autonomy classification, creator/owner authority and trust boundaries.
2. **Memory and context** — SQLite is authoritative for Core instructions, scoped curated records, record revisions, identity settings, guild snapshots, events and message revisions. The context assembler retrieves scoped records and relevant archived messages with provenance.
3. **Intelligence** — a provider adapter contract, registry and model router separate model vendors from the agent runtime. Providers and models must both be explicitly declared free.
4. **Execution** — Discord, local API, MCP, Companion and future tools remain behind permission-enforcing application services.

The agent runtime is disabled by default and is not connected to Discord message handling in 1.2.0. It can prepare context without making a model request. Enabling generation requires an explicit owner-authorised configuration change and an eligible free provider/model. No live provider adapter is included.

The autonomy policy classifies low-impact reversible operations, owner-approval operations, creator-only changes and unknown actions. Unknown actions fail closed. Policy decisions do not replace execution-time checks: every tool must still verify the target scope, current platform permissions and filesystem confinement immediately before acting.

Aster 1.2.5 replaces the Markdown/JSONL runtime store with a single local SQLite database at Memory/aster-memory.sqlite. FTS5 indexes are rebuildable derived structures; if FTS5 is unavailable, the store falls back to bounded indexed SQL scans. Legacy Markdown and JSONL files are intentionally not imported and remain untouched as inactive files. SQLite uses full synchronous commits and rollback-journal mode so a normal local backup contains a single committed database file. Schema changes are versioned with PRAGMA user_version.


## Aster 1.3.0–1.3.1 intelligence architecture

The provider-neutral runtime now includes four distinct task roles: Flash (everyday replies), Specialist (deep reasoning, research, Discord and MCP), Companion (roleplay, creative dialogue, emotional conversation, philosophy and Memory assistance), and Fallback (bounded backup). These are task roles, not separate identities.

A deterministic role router selects one primary role. All roles receive the same protected Aster Core identity, which outranks role instructions and retrieved content. Model-generated tool requests remain proposals; Discord and MCP execution continues through the existing permission-enforcing application services. The Companion may propose Memory changes but cannot directly mutate durable Memory.

The proposed model catalogue uses four exact OpenRouter free variants. Every candidate must remain explicitly free; provider adapters must reject paid variants, billing requirements and paid fallback. OpenRouter's free tier is quota-limited, so a persistent local usage ledger, conservative daily/minute ceilings and fail-closed quota handling are required before activation. The model catalogue is provisional and must be revalidated immediately before connection.

**1.3.0 established the four-role architecture; 1.3.1 adds the optional OpenRouter adapter, persistent quota enforcement, owner-controlled activation and bounded read-only MCP tool use.** Live requests remain disabled unless an API key is configured, external-processing consent is enabled and the owner explicitly activates AI. Do not send secrets, private DMs, confidential server records or unrestricted Memory to external free endpoints.
