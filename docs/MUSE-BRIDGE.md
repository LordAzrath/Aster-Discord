# Muse bridge — connect Muse to Aster over MCP

Aster 1.3.6.4 lets Muse operate Aster with **58 tools** — full normal-AI
parity plus deliveries, tasks, identity, visibility, agent status, action
preview, full tool registry and bridge status — locked to **one paired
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

1. Update Aster to 1.3.6.4, run `Aster Muse On` (enables the gateway and
   restarts Aster). Set `ASTER_MUSE_BRIDGE=0` in `.env` to disable the
   bridge entirely.
2. Install Tailscale on the device running Aster and on the device/network
   Muse connects from, signed in to the same tailnet.
3. Expose only the loopback gateway over tailnet HTTPS, for example:

   ```sh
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

**58 tools in total.** All 50 tools Aster's normal AI uses through the local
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
  Code proposal tools) and `aster_bridge_status`.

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
  `Resume`, `Test`, `Revoke`.
- **Audit.** Every Muse write tool call is recorded (tool, time, success,
  target summary) in the bridge state and shown in the dashboard status /
  `aster_bridge_status`. Message bodies and secrets are not audited.
- **Idempotency.** Write calls may carry `_meta.idempotencyKey`; a repeated
  key within 24 hours returns the original result instead of re-executing.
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
events. Capability-workspace, convenience-kit and agent-chat surfaces remain
Companion/dashboard-only. AutoMod rules can be created/edited/deleted but
Discord rule listing is still not exposed anywhere in Aster.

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
- Cannot reach the host — confirm Aster is running, `tailscale serve status`
  shows the HTTPS proxy to `127.0.0.1:8790`, and both devices are on the
  same tailnet.
