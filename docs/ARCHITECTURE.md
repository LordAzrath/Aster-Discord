# Aster architecture

## Current build

The initial build is a Discord Gateway shell using Node.js and discord.js v14.

- Discord Gateway receives events.
- Slash command handler responds to `/aster ping` and `/aster about`.
- Configuration is loaded from environment variables.
- Access checks deny commands unless the caller is on the configured user allowlist.
- Optional guild allowlisting can further restrict use.
- No AI provider is connected; no model API calls are made.
- No durable memory store is connected.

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

## Component responsibilities

### Event router
Normalises Discord events, identifies the user/server/channel, and decides which workflow should handle the event. Start with explicit slash commands and mentions. Do not enable broad unsolicited responses by default.

### Access and policy
Applies user, server, and channel allowlists before any model or memory access. Default-deny is the initial policy. Channel policy should be explicit and auditable.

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

## Android floating companion

The optional Android app under android-floating/ is a user-started foreground service with a draggable TYPE_APPLICATION_OVERLAY window containing a WebView. It connects only to the localhost dashboard, has no Discord credentials, and requires the user to grant Display over other apps permission. Signed release APKs are built through GitHub Actions after one-time signing setup; they are personal installs, not Play Store releases.

## Aster 0.9.7 service boundaries and future API/MCP integrations

The current code now has a standalone notification adapter at `src/services/native-notification-bridge.js`. It accepts a narrow title/body/event-id contract and does not import Discord.js. The Discord event runtime calls it, but a future trusted service can reuse it without coupling itself to the bot runtime.

Recommended future flow:

`API/MCP adapter → authenticated application services → permission/policy checks → Discord adapter → Discord API`

The dashboard and local terminal should eventually call the same application services. Keep capabilities explicit and narrow: read server/channel/member metadata, browse permitted messages, send or reply in allowlisted channels, create/manage forum posts and threads, add reactions, and request notifications.

Every write must re-check configured user/server allowlists and the bot's current Discord permissions at execution time. Never trust an AI instruction, tool schema, or UI-hidden button as authorization.

Security requirements for any future API/MCP transport:

- Do not expose the Discord bot token, Companion bearer token, or dashboard session token to a model or MCP client.
- Keep the notification bridge bound to `127.0.0.1`; never expose port 8789 to the LAN or internet.
- Authenticate remote callers independently, apply per-user scopes and rate limits, and route them through the same permission-checked services.
- Keep message content out of persistent storage by default. If memory/history is introduced, define retention, export, and deletion behaviour first.
- Keep the provider at `mock` until the user deliberately chooses and configures a provider. No model calls or paid services are part of 0.9.7.

We are not adding a remote MCP server in 0.9.7. The Discord capability layer and permission checks need to be stable first; extracting every dashboard operation behind application services can be a later integration step with its own tests.
