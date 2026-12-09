# Aster 1.2.3 — Memory retrieval, Historian tools and tool registry

## Release intent

1.2.3 makes Aster's existing local Memory and Server Historian meaningfully usable through a controlled, discoverable tool surface. It strengthens retrieval, exposes scoped read-only tools to the local API and MCP, and preserves the Companion approval boundary for Discord writes.

Android/Termux remains the primary runtime. Windows 10/11 remains supported. The Android Companion advances to version 1.2.3 (versionCode 36).

## Memory retrieval

- Curated Memory search normalises Unicode text, ranks title matches above tags and body matches, rewards complete-term and phrase matches, and returns deterministic bounded results.
- Search results carry provenance fields: scope, guild/user association, source, confidence (confirmed, observed, reported or tentative), update time, matched terms and a short excerpt.
- Search supports explicit type and all-requested-tag filters.
- Search is capped at 50 results and 20 unique query terms; excerpts are capped at 320 characters.
- The authoritative Markdown records and rebuildable catalogue remain unchanged. JSONL remains the event/message archive format.
- No cross-guild results: the selected server scope and guild ID are passed through retrieval and checked again at record retrieval.

## Registered tools

The local registry provides a discoverable list of tools, strict input schemas, risk classifications, required scopes and a bounded metadata-only execution audit.

Built-in read-only tools:
- `memory.search`, `memory.get`, `memory.status`
- `memory.events`
- `memory.messages.search`, `memory.messages.list`
- `memory.snapshot`
- `discord.status`

The registry rejects duplicate or malformed names, unknown input fields, missing required inputs, invalid Discord IDs, oversized values, unregistered tools and insufficient credential scopes. It never returns handler functions or filesystem paths. Tool execution audit records tool name, caller label, status and timestamp only; it does not retain input or result content and is bounded to 200 entries.

Only explicitly registered `read-only` tools can execute in this release. The registry's proposal classification is reserved for future integration; it does not provide a bypass around the existing approval broker. No shell, arbitrary filesystem, arbitrary HTTP, or unrestricted Discord action tool is registered.

## Local API and MCP

New API routes:
- `GET /api/v1/tools` — discover tools and their JSON-compatible schemas (read scope).
- `POST /api/v1/tools/execute` — execute a registered read-only tool (read scope).
- `GET /api/v1/tools/audit` — inspect bounded metadata-only execution audit (review scope).

New MCP tools:
- `aster_list_tools`
- `aster_execute_read_tool`

MCP remains local stdio and uses its dedicated local API credential. The API remains loopback-only. API documentation describes the new routes and scopes. Discord writes continue to create proposals and require Companion approval; the tool registry cannot approve or execute them.

## Security and privacy

- Guild-scoped tools require a valid Discord snowflake and apply the configured guild allowlist semantics.
- Memory record retrieval rechecks the requested guild and record scope.
- Archived message/event retrieval always requires an explicit guild ID.
- Tool inputs reject additional properties; schemas and outputs are bounded.
- Tool discovery returns metadata only, never executable handlers, credentials, local paths or environment values.
- Audit is review-scoped and content-free.
- Unknown tools and unknown risk classifications fail closed.
- No new network listener, remote MCP transport, cloud storage or external service is introduced.

## Provider and autonomy boundaries

- AI remains disabled. No model calls, provider adapters, paid services, billing or paid fallback.
- No autonomous Discord replies or server administration.
- No provider-driven Memory extraction or automatic personality inference.
- No change to the authoritative Memory storage format.
- Existing Companion approval remains the only route for Discord write proposals.

## Validation

CI must run the complete Node test suite, repository checks, dependency audit, JavaScript syntax checks, Android debug/release Companion builds and Windows syntax/Companion/package checks. Tests cover ranking, provenance, strict schema validation, tool registration, bounded audit, guild isolation, API credential scopes and MCP discovery/execution.

Device-side update and smoke testing still must be performed after merge: run `Update`, then `Update App`, then `Run`. A repository merge does not update an existing Termux installation by itself.

## Windows Companion

- Adds a dedicated Private Aster Chat tab beside Control Centre and Approvals.
- Uses the Windows Companion's independent DPAPI-protected credential against the existing loopback-only API.
- Creates a fresh session ID per new chat; temporary conversations remain in memory, expire after inactivity and clear when Aster stops.
- The UI reports disabled/unavailable generation honestly; no provider is selected and no model request is made while AI remains disabled.
- Windows helper commands are restricted to the existing actions, approve/reject and agent status/chat operations. The API remains bound to loopback.
- Desktop API calls have a short timeout; long-running maintenance commands retain a separate longer timeout so Update and Backup are not interrupted.
- Windows Companion version metadata is aligned to 1.2.3.
