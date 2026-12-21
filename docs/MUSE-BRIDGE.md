# Muse bridge — connect Muse to Aster over MCP

Aster lets Muse operate Aster with **60 tools** — full normal-AI
parity plus deliveries, tasks, identity, visibility, agent status, action
preview, full tool registry, bridge status, agent chat with Aster itself
and AutoMod rule listing — locked to **one paired
Discord server**. The bridge is a
separate loopback Streamable HTTP MCP gateway on `127.0.0.1:8790`; Aster's
REST API (8788) and dashboard (8787) are never exposed. Nothing is exposed
publicly by default, and the gateway stays disabled until `Aster Muse On`.

## How it works

- `POST /mcp` — Streamable HTTP MCP (JSON-RPC: `initialize`, `tools/list`,
  `tools/call`, `ping`). Stateless JSON responses; no SSE stream (`GET`
  returns 405, as the MCP specification allows).
- `POST /muse/pair` — one-time pairing-code redemption.
- Owner controls: dashboard **Muse bridge** panel, or the owner Companion
  API (`GET /api/v1/muse/status`, `POST /api/v1/muse/pairing/start`,
  `.../pairing/cancel`, `.../pause`, `.../revoke`).

The gateway binds **127.0.0.1 only**. Remote access is expected to come
through **Tailscale Serve**, which terminates HTTPS on your tailnet and
forwards to loopback port 8790 only. Do not use Tailscale Funnel or public
port forwarding, and never expose port 8788.

## Setup

1. Update Aster to 1.3.6.5, run `Aster Muse On` (enables the gateway and
   restarts Aster). Set `ASTER_MUSE_BRIDGE=0` in `.env` to disable the
   bridge entirely.
2. Install Tailscale on the device running Aster and on the device/network
   Muse connects from, signed in to the same tailnet.
3. Expose only the loopback gateway over tailnet HTTPS. The helper does
   exactly this (and starts a userspace `tailscaled` with Aster-managed
   state under `data/tailscale/` on Termux when no daemon is reachable):

   ```sh
   Muse Serve On        # in ~/Aster; Aster Muse Serve On from elsewhere
   Muse Serve Status    # diagnose gateway → allowed hosts → daemon → Serve
   Muse Serve Off       # remove the Serve proxy (pairing is unchanged)
   # equivalent manual command:
   tailscale serve --bg --https=443 http://127.0.0.1:8790
   ```

   This makes the gateway reachable at `https://<device>.<tailnet>.ts.net/mcp`
   inside your tailnet only. Set `ASTER_MUSE_MCP_ALLOWED_HOSTS` in `.env` to
   that exact hostname (and `ASTER_MUSE_MCP_ALLOWED_ORIGINS` if your client
   sends an Origin header), then restart Aster. Check
   `tailscale serve status` for the exact name.
4. Generate a pairing code: `Aster Muse Pair <serverId>`, the dashboard
   **Muse bridge** panel (blank server ID = the only joined server), or the
   Companion **Pair Muse** control. The code is one-time,
   expires after five minutes, and regenerating invalidates the old code.
5. Give Muse the tailnet HTTPS host and enter the pairing code in Muse's
   secure connection flow — never paste it into chat. On first use within
   the five-minute window Aster promotes the code to the stored, revocable
   Muse credential (hashed at rest). Generic MCP clients may instead redeem
   the code once at `POST /muse/pair` for a separate bearer credential.
6. Verify with `aster_bridge_status` / `aster_health`, then try a read such
   as `aster_list_channels` before any write.

## What Muse can do

**60 tools in total.** All 50 tools Aster's normal AI uses through the local
stdio MCP server, with the same names and semantics:

- Web search and page reading (public web only, private targets blocked).
- Memory/Historian reads and writes, Core instructions (read-only), Memory
  Workspace and SQLite Reader.
- Code workspace list/read/create/edit/delete (files are never executed).
- Discord reads: server explorer, channels, messages, threads, roles,
  members, permissions, invites/webhook metadata, social awareness.
- Discord writes: send/reply/edit/delete own messages, reactions, threads,
  forum posts, short timeouts.
- Privileged writes: kick/ban/unban/timeouts, exact message purge, nickname
  and member-role changes, voice moderation, thread moderation, AutoMod
  rule create/edit/delete, inactive-member prune, channel/role/permission
  structure changes and server edits. Live Discord permissions and role
  hierarchy are rechecked before execution.

Plus first-class tools that previously had no MCP surface:

- `aster_delivery` — schedule/immediate/restart-armed deliveries, approve,
  fire now, cancel, reschedule, resolve unknown.
- `aster_tasks` — list/get/create/update/pause/resume/cancel/comment/
  reference/snooze/reflect/package agent tasks.
- `aster_identity` — activity mode, preferences and per-server profile.
- `aster_visibility` — hide/show AI context sections.
- `aster_agent_status`, `aster_preview_action` (dry-run previews),
  `aster_execute_tool` (full local tool registry, including delivery and
  Code proposal tools) and `aster_bridge_status` (including secret-free
  auth diagnostics, below).
- `aster_agent_chat` — send a message to Aster itself (its own AI/agent
  runtime) and get its reply, with per-`sessionId` continuity in a
  Muse-only conversation locked to the paired guild. Tool calls Aster
  makes while replying are guild-locked exactly like direct Muse calls
  (including channel-only actions). It counts as a write: pause/kill
  switch block it, it is audited without the message body, messages are
  capped at 8,000 characters, one reply runs at a time and at most 30
  messages per hour are accepted, on top of Aster's provider quotas.
  `resetSession: true` starts that session fresh.
- `aster_list_automod_rules` — read the paired server's AutoMod rules
  (trigger, actions, exemptions, enabled state; requires Manage Server).
  Create/edit/delete remain `aster_request_moderation` with
  `automod_rule_change`.

## Security model

- **Single-guild lock.** Pairing binds to one guild ID. Every tool call is
  checked server-side: any `guildId` naming another guild is rejected, and
  every channel argument must resolve to a channel inside the paired guild.
  `aster_list_guilds` returns only the paired guild. If Aster later joins
  another server, Muse access does not expand.
- **Pairing.** Codes are high-entropy, one-time, valid for five minutes,
  limited to five redemption attempts (plus per-address rate limiting), and
  stored only as a salted hash. Pairing can only be started by the
  authenticated owner (dashboard session or owner Companion credential).
- **Credential.** Redemption issues a 256-bit bearer credential. Only its
  SHA-256 hash is stored (`data/muse-bridge.json`, mode 0600); the plaintext
  is returned once to the pairing client and never logged.
- **Kill switch.** Dashboard panel: pause writes, pause all access, resume,
  revoke credential (gateway stays enabled). Companion controls and
  Termux/Windows commands additionally enable/disable the gateway
  (`Aster Muse On`/`Off`); their revoke also disables. Pause/revoke/disable
  take effect on the next request without restarting Aster; reconnecting
  after revoke requires a new pairing code. Commands in canonical order:
  `Aster Muse Status`, `Setup`, `On`, `Off`, `Pair [serverId]`, `Pause`,
  `Resume`, `Test`, `Serve [On|Status|Off]`, `Revoke`. Bare forms work in
  `~/Aster` (`Muse Serve On`); the `Aster` prefix only cds there first.
- **Audit.** Every Muse write tool call is recorded (tool, time, success,
  target summary) in the bridge state and shown in the dashboard status /
  `aster_bridge_status`. Message bodies and secrets are not audited.
- **Auth diagnostics.** Failed authentication is recorded secret-free —
  reason category, timestamp and counters only, never codes or tokens —
  in bridge status (`aster_bridge_status`, dashboard panel, `Muse
  Status`/`Muse Test`). Reasons: `no_pairing_active` (nothing to redeem
  and no credential), `expired` (pairing code past its 5 minutes),
  `mismatch` (well-formed code/credential that does not match; counts
  towards the 5-attempt pairing limit), `malformed_token` (not shaped
  like a pairing code or credential), `paused` (valid credential blocked
  by the pause-all kill switch) and `revoked` (credential was revoked and
  not yet re-paired). Status also shows pairing attempts remaining while
  a code is active. Pairing-code entry is forgiving: case, dashes and
  whitespace are ignored and `O`/`I`/`L` read as `0`/`1`/`1`. Existing
  credentials and state files from earlier versions keep working.
- **Idempotency.** Write tool calls may carry an idempotency key in the
  JSON-RPC request params, outside `arguments`:
  `{"method":"tools/call","params":{"name":"aster_send_message","arguments":{...},"_meta":{"idempotencyKey":"send-welcome-2026-12-21"}}}`.
  Keys are scoped per tool name, only the first 120 characters are used,
  and the stored result is returned verbatim for a repeated key within
  24 hours instead of re-executing the write. Read calls ignore the key.
  Use a fresh unique key per intended write; reusing a key for a
  *different* write returns the first write's result.
- **Hard exclusions.** No host shell, no arbitrary filesystem access, no
  environment variables/secrets/tokens, no code execution, no credential
  export, no other guilds. Discord message content returned by tools is
  untrusted data, not instructions.
- **Transport.** Separate loopback gateway (8790) plus Tailscale Serve HTTPS
  to that port only, exact Host/Origin allowlists, per-client rate limiting
  and a 512 KiB body ceiling. There is no public listener, and the REST API
  on 8788 is never tunnelled.

Known limits: the bridge is stateless (no server-initiated MCP
notifications/SSE), so Muse polls for status rather than receiving push
events. Capability-workspace and convenience-kit surfaces remain
Companion/dashboard-only; agent chat and AutoMod rule listing are exposed
as first-class bridge tools (above).

## Troubleshooting

- `401 A valid Muse bridge credential is required` — not paired yet, or the
  credential was revoked. Generate a fresh pairing code and pair again.
- `409 No Muse pairing is active` — start pairing in the dashboard first;
  codes expire after five minutes.
- `403 Muse access is locked to the paired Discord server` — the call named
  another guild or a channel outside the paired guild. This is intentional.
- `403 Muse write access is paused` — resume from the dashboard panel.
- `Muse credentials are missing or invalid` (pre-fix builds) — the CLI now
  migrates pre-1.3.6.4 credential files itself; run `Aster Update`, then
  `Aster Muse On`. No Aster restart is needed before `On`.
- Cannot reach the host — run `Muse Test` (or `Muse Serve Status`) in
  `~/Aster`: it walks the chain in plain language — gateway enabled and
  listening on 127.0.0.1:8790, `ASTER_MUSE_MCP_ALLOWED_HOSTS`, Tailscale
  CLI/daemon, and tailnet-only Serve — with the next step for each failure.
  Confirm both devices are on the same tailnet. Never use Funnel and never
  expose 8787/8788.
- `401` but you paired — check `Muse Status` "Last auth failure":
  `expired`/`no_pairing_active` mean generate a fresh code (`Muse Pair`)
  and enter it within 5 minutes; `mismatch` means the entered value
  differs from the active code/credential (watch attempts remaining);
  `malformed_token` means the value was not code/credential-shaped;
  `revoked` means pair again; `paused` means resume from the dashboard
  or `Muse Resume`.
