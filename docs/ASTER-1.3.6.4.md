# Aster 1.3.6.4 — Muse Integration & Unified AI Access

Status: implementation specification for the 1.3.6.4 feature branch.

## Architectural contract

Muse is an independent external AI client. It must not call, select, route through, or otherwise depend on Aster's Flash, Specialist, Companion, or Fallback model roles. Those four roles, their provider configuration, task routing, quotas and behaviour remain unchanged.

Both Aster's existing four-role runtime and Muse access the same underlying Aster capability services through separate authorised entry points:

```
Aster four-role runtime ── existing internal MCP/API path ──┐
                                                            ├── Shared Aster capability services
Muse ── remote MCP gateway ── Muse identity/policy ─────────┘
```

The shared services remain the authority for Discord permissions, owner authority, guild scope, Memory protection, task policy, and the hard Code execution boundary.

## Scope

- Add a remote MCP Streamable HTTP gateway that exposes the existing supported Aster tool catalogue without copying or maintaining a second hand-written tool catalogue.
- Preserve the current stdio MCP transport for local MCP clients.
- Add a dedicated Muse client identity and independently revocable credential. Never reuse the local MCP, REST, Android Companion, or Windows Companion credential.
- Enforce client scopes and per-tool permissions at request time, not only by hiding tools from `tools/list`.
- Attribute requests and tool executions to the Muse identity in audit/activity records.
- Add a Muse settings surface with enable/disable, connection state, credential rotation/revocation, exposed capability overview, permissions, last activity, diagnostics, and emergency disconnect.
- Add the command registry entries: `Aster Muse`, `Aster Muse Setup`, `Aster Muse On`, `Aster Muse Off`, `Aster Muse Status`, `Aster Muse Test`, and `Aster Muse Revoke`.
- Keep Android and Windows Companion settings and status behaviour aligned. Keep Termux and Windows command aliases generated from the existing shared command registry.
- Update installation, updater, release metadata, documentation, and coordinated Android/Windows release assets.

## Security and compatibility requirements

1. Keep the existing REST API bound to `127.0.0.1`. Do not expose it publicly.
2. The remote MCP gateway must have its own authentication and policy layer. HTTPS is mandatory for any public/tunnel endpoint.
3. Use a random high-entropy, revocable per-client credential. Store only a verifier/hash where practical; redact credentials from logs and diagnostics.
4. Apply an explicit allowlist of tool names and scopes for the Muse client. A registry addition must not silently become remotely exposed.
5. Recheck authorisation at execution time. Tool listing is not an authorisation boundary.
6. Preserve Discord guild allowlists, live Discord permissions, role hierarchy, owner-only moderation constraints, and existing approval policy.
7. Preserve Memory scope restrictions and keep protected Core instructions read-only.
8. Code workspace file operations may remain available only within the existing private workspace and existing owner identity rules. Code execution, arbitrary shell, unrestricted filesystem access, and wider-phone access remain hard-blocked.
9. Apply rate limits, request/body/response size limits, timeouts, session limits, duplicate-action protection where applicable, and safe failure behaviour.
10. Record client identity, tool name, result status, and timestamps without recording secrets or unnecessary private content.
11. Disable/revoke must take effect immediately for existing sessions. Aster offline must fail closed.
12. No paid hosting, model, API, tunnel, or subscription dependency may be introduced as a requirement. A free/self-hosted option may be documented, but its availability and uptime limits must be explicit.

## Muse compatibility strategy

Meta's public Muse documentation confirms Custom Connectors, but does not specify a universal arbitrary-MCP setup workflow. Therefore:
- Prefer standard MCP Streamable HTTP for accounts whose Custom Connector flow accepts remote MCP.
- Provide a documented API-based Custom Connector fallback if the consumer Muse account cannot connect to an MCP endpoint.
- Require a publicly reachable HTTPS endpoint for cloud-hosted Muse; loopback/private addresses are not reachable from Meta's cloud.
- Verify the actual free-plan account with a read-only health/status call before enabling any write capability.
- Never assume a custom connector is reviewed by Meta or that it enforces Aster's permissions. Aster remains the enforcement point.

## Implementation sequence

1. Extract the existing MCP tool catalogue into a reusable server factory. Keep stdio behaviour unchanged.
2. Add the HTTP transport and isolated Muse authentication/policy gateway. Add unit and protocol integration tests.
3. Add credential lifecycle, audit attribution, execution-time scope checks, and rate/resource limits.
4. Add shared command-registry commands and Termux/Windows aliases.
5. Add matching Android/Windows Muse settings and status surfaces.
6. Add installer/updater migration and rollback handling without overwriting local configuration or data.
7. Update release workflow and version metadata only after the coordinated builds are ready.

## Required verification before merge

- Existing complete Node test suite and repository checks.
- MCP stdio regression tests to prove local clients remain unchanged.
- Streamable HTTP initialize, tools/list, tools/call, session/reconnect, malformed request, timeout, offline, and oversized payload tests.
- Missing/invalid/revoked credential tests; per-client and per-tool allow/deny tests; immediate revoke tests.
- Audit attribution tests proving Muse activity is not recorded as the internal MCP client or any Aster model role.
- Tests proving the four model roles and routing configuration are unchanged.
- Tests proving Code execution, arbitrary shell, unrestricted filesystem, and wider-phone access remain blocked.
- Discord permission/owner/guild-scope and Memory/Core-protection regression tests.
- Android debug and signed release builds; Windows x64 package/portable build; Termux command registry and updater preservation tests.
- Muse free-plan compatibility test, starting read-only. If the account cannot consume MCP, validate the documented API-connector fallback instead.
- No merge while any required check is failing or unverified.

## Explicit non-goals

- Muse is not a fifth Aster model role.
- Muse does not get access to Aster model provider credentials or model APIs.
- No change to the four-role model architecture, model selection, OpenRouter setup, quotas, or £0-first provider policy.
- No public exposure of the existing local REST API.
- No code execution, arbitrary shell, unrestricted device access, or bypass of existing approvals and permissions.
