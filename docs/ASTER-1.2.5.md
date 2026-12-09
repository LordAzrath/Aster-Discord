# Aster 1.2.5 — SQLite Memory engine

## Release purpose

1.2.5 replaces the old multi-file Markdown/JSONL runtime Memory implementation with one transactional local SQLite database. The user explicitly approved a clean start and does not require conversion of the existing Markdown/JSON records. No legacy import is performed.

## Runtime storage

- Authoritative database: `Memory/aster-memory.sqlite`.
- Database schema version: 2, stored in SQLite `PRAGMA user_version`.
- Runtime dependency: Node.js 22.13 or newer, using the built-in `node:sqlite` module. No new npm package or native addon is required.
- SQLite uses full synchronous commits and rollback-journal mode (`journal_mode=DELETE`) so a completed database is a single-file backup target without persistent WAL sidecars.
- Android/Termux creates the Memory directory with mode 0700 and the database with mode 0600. Windows inherits the current-user-only ACL applied to the Memory directory by the Windows runner.
- Database paths are resolved under the configured Memory root. The root and database are rejected if they are symbolic links.
- Core instructions and identity settings are stored in database tables; no active `Memory/Identity/settings.json` file is created.

## Tables and data model

| Table | Purpose |
|---|---|
| `core_documents` | Protected Aster identity, authority, security and Memory policy |
| `memory_records` | Curated records with global-user, per-server and general scopes |
| `memory_record_revisions` | Previous record snapshots and revision timestamps |
| `memory_record_links` | Explicit relationships between curated records |
| `events` | Chronological Gateway and reconciliation events |
| `messages` | Latest known message state per Discord message ID |
| `message_revisions` | Append-only message create/edit/delete history |
| `guild_snapshots` | Historical guild, channel, role, emoji and sticker snapshots |
| `app_settings` | Owner-controlled local identity settings |
| `maintenance_log` | Metadata for completed maintenance operations |

Curated records retain stable IDs, scope, source, confidence, tags, timestamps and revision numbers. User-global profiles remain separate from server-member profiles. Server-scoped records require a valid guild ID. Related server records cannot link across different guilds.

## Search and context retrieval

- FTS5 virtual tables provide Unicode-aware full-text search where the bundled SQLite build supports FTS5.
- If FTS5 creation or querying is unavailable, the service falls back to bounded SQL retrieval and in-process ranking. Memory still initialises; it does not fail just because FTS5 is absent.
- Curated record ranking favours exact title/phrase matches and tags while retaining partial-term results.
- Message search covers captured revisions, including content captured before a later delete event. A Discord delete event generally does not contain deleted message content; Aster can only preserve content it previously captured.
- All search and history calls accept guild scope and are bounded. Tool-registry calls fail closed for guilds outside the configured allowlist.
- The provider-neutral context contract is unchanged: protected Core instructions are separate from provenance-labelled reference data. Archived Discord text is never promoted to system instructions.

## Owner controls and maintenance

The existing owner-gated record create/update/archive/restore/move/link APIs now write transactions to SQLite. Identity activity modes and per-server identity profiles are persisted in `app_settings`.

New local commands (standalone and `Aster`-prefixed forms):

- `Memory Verify` — run SQLite integrity checks.
- `Memory Optimize` — run `PRAGMA optimize` and record maintenance metadata.
- `Record History <record-id>` — inspect bounded curated-record revisions.
- `Memory Reindex` — rebuild derived full-text indexes.
- Existing `Memory Status`, Search, Events, Messages and Snapshot commands now read SQLite.

The local dashboard includes a Memory database panel with status, database size, counts, FTS capability, Verify and Optimize controls. Windows Companion includes Memory status, Verify and Optimize controls. Dashboard maintenance is owner-authorised and same-origin protected. Windows maintenance requires the authenticated Windows Companion credential and configured owner authority. The REST API exposes read-only integrity verification and an owner-only Companion optimization route. MCP can discover and execute the new read-only Memory verification and revision-history tools.

## Migration and compatibility

- The active Memory service creates a fresh SQLite database on first 1.2.5 startup.
- Existing Markdown, JSONL, catalogue and snapshot files are intentionally **not imported**. This was an explicit product decision; the old data is not silently merged into the new database.
- Legacy files are left untouched in place rather than automatically deleted. They are inactive and are not read by the new Memory engine. They may be removed manually after the new database is confirmed healthy.
- The old JSON identity settings are also not imported; identity defaults to balanced with no server profiles until reconfigured.
- Local Aster backups include the SQLite database because they already include the Memory directory. The rollback-journal mode avoids persistent WAL sidecars.
- There is no cloud sync, OAuth, external database, remote storage or AI provider call.

## Validation targets

CI must verify:
- Node syntax and complete test suite, including SQLite database initialisation, scoped CRUD, revision history, FTS/fallback search, context isolation, message edits/deletes, snapshots, integrity, CLI and identity persistence.
- Production dependency audit with zero known vulnerabilities.
- Android debug and signed Companion APK builds.
- Windows PowerShell syntax, desktop Companion build and portable Windows package assembly.
- Dashboard and REST API origin/credential checks, plus Windows Companion maintenance authorization.

## Scope deliberately deferred

No AI model provider is registered, no model calls are made, and no automatic personality inference or AI-driven Memory extraction is enabled. Semantic embeddings, background schedulers, cloud backup and external database adapters remain later opt-in work.
