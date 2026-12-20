# Aster 1.3.6.4 — Muse Integration & Unified AI Access

## Release metadata

- Node package: **1.3.6.4**
- Android Companion: **1.3.6.4**, version code **82**
- Windows Companion: **1.3.6.4**
- Muse is an independent external client of Aster's capability layer. It is not a fifth model role.

## Architecture contract

Muse connects to Aster's shared authorised capability services through its own MCP identity and remote-capable Streamable HTTP endpoint. Aster's existing four-role model architecture remains unchanged:

- Flash, Specialist, Companion and Fallback continue to route their own requests exactly as before.
- Muse never calls or routes through any of those four models.
- Both paths reuse the same MCP tool catalogue and the same local API enforcement for owner identity, Discord permissions, server scope, Memory boundaries and Code workspace restrictions.

The existing local stdio MCP server remains available for local clients. Its tool catalogue is now created by a reusable server factory, and the Muse HTTP gateway calls that same factory rather than maintaining a duplicate catalogue.

## Muse gateway

- Local endpoint: \`http://127.0.0.1:8790/mcp\`
- Health endpoint: \`http://127.0.0.1:8790/health\`
- Transport: MCP Streamable HTTP (SDK handler supports modern and stateless legacy protocol traffic).
- Bind address is hard-pinned to \`127.0.0.1\`. Aster's existing REST API remains loopback-only on port 8788.
- The gateway is disabled by default and starts only when the Muse credential is enabled.
- The Muse credential is a separate random 256-bit bearer token. Only its SHA-256 verifier is stored in \`data/api-credentials.json\`; the token itself is in the owner-private \`data/api-muse-bootstrap\` file. The data directory is private.
- Muse receives only the existing MCP \`read\` and \`propose\` scopes. The API checks the Muse identity and enabled state on every request.
- The gateway has a 512 KiB request-body ceiling, a persistent per-client request budget, bounded HTTP timeouts, and an activity journal that records request method/tool identity without arguments or secrets.
- Revocation and disable are checked on each new request. Enabling requires an Aster restart so the local API loads the active credential verifier. Disable and revoke take effect immediately without restarting; after a rotation, use Muse On to restart and re-enable with the new credential.

The gateway is deliberately not exposed to the LAN or internet directly. A cloud-hosted Muse connector cannot reach a loopback address. If the Muse account accepts custom remote MCP connectors, expose only port 8790's \`/mcp\` path through a trusted HTTPS tunnel with authentication preserved. Configure `ASTER_MUSE_MCP_ALLOWED_HOSTS` to the exact public connector hostname; if the client sends an `Origin` header, also configure its exact value in `ASTER_MUSE_MCP_ALLOWED_ORIGINS`. Unlisted Host and Origin values are rejected. Never use a wildcard allowlist. Never tunnel or publish port 8788, the dashboard, or the raw local REST API. No tunnel provider is bundled or required; check provider free-tier and uptime terms before choosing one.

## Setup and commands

Run these from the Aster project directory or use the Aster-prefixed shell/Companion commands:

| Command | Action |
|---|---|
| \`Aster Muse\` | Show Muse status |
| \`Aster Muse Setup\` | Show local endpoint and bearer credential |
| \`Aster Muse On\` | Enable Muse and restart Aster |
| \`Aster Muse Off\` | Disable access immediately and restart Aster |
| \`Aster Muse Status\` | Show enabled state, scopes and local endpoint |
| \`Aster Muse Test\` | Check the local gateway health endpoint |
| \`Aster Muse Revoke\` | Rotate the token, disable Muse and restart Aster |

The Android and Windows Companion Settings tabs expose matching Muse status, setup, enable, disable, test and revoke controls. The setup action displays the secret token; copy it only into the trusted connector configuration and do not share it in chat, screenshots or logs. Termux Widget also includes Status, Setup, On, Off and Test shortcuts; Revoke remains a deliberate command-only action to reduce accidental credential rotation.

## Permissions and safety boundaries

Muse's MCP tool catalogue is the same catalogue available through Aster's existing stdio MCP server. Tool listing is not an authority bypass: the local API rechecks the client identity and scopes, owner identity, joined-server boundary, live Discord permissions and role hierarchy for each operation.

- Discord actions remain bounded by the bot's actual permissions and the existing owner-only constraints for privileged moderation and structural changes.
- Memory access remains owner-scoped. Protected Core instructions are readable but cannot be edited through ordinary Memory tools.
- Code workspace file listing, reading and create/edit/delete operations remain limited to the existing private Code workspace.
- Code execution, arbitrary shell execution, unrestricted filesystem access and wider-phone access remain hard-blocked.
- The Muse identity has no Companion approval/review/approve/reject scopes and cannot approve owner actions.
- The four Aster model roles, provider credentials, OpenRouter configuration, model quotas and routing remain untouched.

## Muse compatibility status

The endpoint implements standard MCP Streamable HTTP with bearer authentication. The consumer Meta Muse Custom Connector experience and free-plan acceptance of arbitrary MCP endpoints must still be verified against the user's actual account. Aster does not claim that every Muse account accepts this transport. If that account cannot connect to MCP, an API-style Custom Connector fallback is a separate compatibility task; do not expose the local REST API as a workaround.

## Verification and merge gate

The branch adds coverage for:
- Shared MCP server factory and unchanged stdio entry point.
- Separate Muse credential generation, hashing, default-disabled migration and preservation of existing credentials.
- Muse API identity, owner-scoped Core Memory read and disabled-client rejection.
- Loopback-only binding, bearer authentication, immediate disable, HTTP body bounds, persistent request limits and audit attribution.
- Shared MCP catalogue visibility over the remote HTTP endpoint.
- Android and Windows Muse settings and command registry parity.

The pull request must also pass the repository's full Node syntax and test suite, Termux shortcut checks, Android debug build, Windows PowerShell syntax checks and Windows self-contained publish. A signed Android release artifact is produced only by the coordinated release workflow when its signing secrets are available. Live Muse account compatibility is a separate read-only acceptance test and must be recorded honestly before treating the connection as production-verified.

## Explicit non-goals

- No model routing through Aster's four roles.
- No fifth Aster model role or new provider.
- No paid model, hosting, connector, tunnel or API dependency.
- No public exposure of the local REST API or dashboard.
- No arbitrary code execution, shell access or wider-phone access.
