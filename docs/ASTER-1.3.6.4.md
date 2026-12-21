# Aster 1.3.6.4 — Muse Integration & Unified AI Access

## Release metadata

- Node package: **1.3.6.4**
- Android Companion: **1.3.6.4**, version code **82**
- Windows Companion: **1.3.6.4**
- Muse is an independent external client of Aster's capability layer. It is not a fifth model role.

## Architecture contract

Muse connects to Aster's shared authorised capability services through its own MCP identity and a separate loopback Streamable HTTP gateway. Aster's existing four-role model architecture remains unchanged:

- Flash, Specialist, Companion and Fallback continue to route their own requests exactly as before.
- Muse never calls or routes through any of those four models.
- The existing local stdio MCP server remains available for local clients, unchanged.
- Muse gets **full normal-AI parity**: all 50 tools Aster's normal AI uses through the stdio MCP server, plus first-class `aster_delivery`, `aster_tasks`, `aster_identity`, `aster_visibility`, `aster_agent_status`, `aster_preview_action`, `aster_execute_tool` and `aster_bridge_status` — **58 tools** in total, including Memory/Historian reads and writes and Code workspace list/read/create/edit/delete in the same fashion as the other AIs. There is no read/propose-only limitation for paired Muse.

## Muse gateway

- Local endpoint: `http://127.0.0.1:8790/mcp`; health: `http://127.0.0.1:8790/health`; pairing redemption: `POST http://127.0.0.1:8790/muse/pair`.
- Transport: stateless Streamable HTTP MCP (JSON-RPC `initialize`/`tools/list`/`tools/call`/`ping`; no SSE stream, `GET` returns 405).
- Bind address is hard-pinned to `127.0.0.1`. Aster's REST API (8788) and dashboard (8787) remain loopback-only and are never tunnelled.
- The gateway is disabled by default and starts only after `Aster Muse On` and an Aster restart. `Aster Muse Off`, pause and revoke take effect on the next request without restarting.
- **Pairing:** the owner generates a regenerating one-time pairing code (`Aster Muse Pair <serverId>`, dashboard Muse bridge panel, or Companion Pair control). Codes are high-entropy, expire after five minutes, allow five redemption attempts plus per-address rate limiting, and are stored only as a salted hash. Entering the code in Muse's secure connection flow promotes it to the stored revocable credential on first use; generic MCP clients may redeem once at `POST /muse/pair` for a 256-bit bearer credential. Only credential hashes are stored (`data/muse-bridge.json`, mode 0600); plaintext is never logged. No long-lived token is shown in setup.
- **Single-guild lock:** pairing binds to one Discord server. Every tool call is checked server-side — any `guildId` naming another guild is rejected and every channel argument must resolve inside the paired guild. `aster_list_guilds` returns only the paired guild.
- **Kill switch and audit:** pause writes, pause all access, resume, disable and revoke from dashboard, Companion, Termux/Windows commands or the owner Companion API. Every write tool call is audited; `_meta.idempotencyKey` dedupes retries for 24 hours.
- Exact Host/Origin allowlists, persistent per-client rate limiting, a 512 KiB request-body ceiling, bounded timeouts, and an activity journal that records method/tool identity without arguments or secrets.
- `aster_execute_read_tool` genuinely rejects non-read registry tools; `aster_execute_tool` is the explicit full-registry path.

Remote access: expose **only port 8790** through Tailscale Serve HTTPS (`tailscale serve --bg --https=443 http://127.0.0.1:8790`), set `ASTER_MUSE_MCP_ALLOWED_HOSTS` to the exact `<device>.<tailnet>.ts.net` hostname (and `ASTER_MUSE_MCP_ALLOWED_ORIGINS` if the client sends an Origin header), and restart Aster. Never use Funnel or port-forwarding, and never tunnel port 8788, the dashboard, or the raw local REST API. See [MUSE-BRIDGE.md](MUSE-BRIDGE.md) for the full setup and security model.

## Setup and commands

| Command | Action |
|---|---|
| `Aster Muse` / `Aster Muse Status` | Show enabled/paired/pause state and local endpoint |
| `Aster Muse Setup` | Show endpoint and pairing instructions (no secret token) |
| `Aster Muse On` | Enable the gateway and restart Aster |
| `Aster Muse Off` | Disable access immediately |
| `Aster Muse Pair [serverId]` | Generate a one-time pairing code (5 minutes) |
| `Aster Muse Pause` | Pause Muse write tools immediately |
| `Aster Muse Resume` | Resume Muse writes and all access |
| `Aster Muse Test` | Check the local gateway health endpoint |
| `Aster Muse Revoke` | Revoke the paired credential and disable Muse |

Android and Windows Companion Settings expose matching status, setup, enable, disable, pair, pause, resume, test and revoke controls. Termux Widget includes Status, Setup, On, Off, Test, Pair, Pause and Resume shortcuts; Revoke remains a deliberate command/Companion action.

## Permissions and safety boundaries

- Discord actions remain bounded by the bot's actual permissions, role hierarchy and existing owner-only constraints for privileged moderation and structural changes, rechecked live before execution.
- Memory access is owner-scoped exactly as for the normal AI: Memory Workspace, Historian, direct manage and proposal changes; protected Core instructions are readable but not editable through ordinary Memory tools. Server-scoped Memory is locked to the paired guild.
- Code workspace list/read/create/edit/delete stays inside the private Code workspace with path-traversal rejection. Code files are never executed.
- Hard exclusions: host shell, arbitrary filesystem access, environment variables/secrets/tokens, code execution, credential export, and any guild other than the paired guild.
- The four Aster model roles, provider credentials, OpenRouter configuration, model quotas and routing remain untouched.
- `package-lock.json` is now committed (use `npm ci`), and real-looking IDs/public key in `.env.example` are placeholdered.

## Muse compatibility status

The endpoint implements standard MCP Streamable HTTP with bearer authentication. Live pairing against the owner's actual Muse account and device remains a manual acceptance step: update Aster on the device, run Tailscale Serve to 8790, generate a pairing code, register it through Muse's secure flow, and verify with a read before any write. No live Discord verification is claimed by the automated tests (Discord is mocked there).

## Verification and merge gate

Coverage includes pairing one-time/hash-at-rest/expiry/attempt-lock/regeneration, credential promotion from the secure flow, parity `tools/list` against the stdio catalogue, guild/channel lock rejection, Memory and Code create/read/update/delete via `tools/call` with traversal and foreign-guild denial, write audit, idempotency dedupe, read-tool backdoor refusal, pause-writes/pause-all, gateway Host/Origin rejection, immediate disable, and Android/Windows/Termux command parity. The release must pass the full Node suite and `npm run check`, Android builds, and Windows PowerShell/publish checks in CI before merging.

## Explicit non-goals

- No model routing through Aster's four roles and no fifth Aster model role.
- No paid model, hosting, connector, tunnel or API dependency.
- No public exposure of the local REST API or dashboard.
- No arbitrary code execution, shell access or wider-phone access.
- No server-initiated MCP notifications in this release; Muse polls for status.
