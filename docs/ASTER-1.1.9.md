# Aster 1.1.9 — Memory, Storage and Server Historian

## Release intent

Aster 1.1.9 establishes the persistent, local-first knowledge foundation for the AI integration planned for later releases. No AI provider is included or called in this release.

## Local Memory layout

Aster creates a private \`Memory/\` directory beside the application source on both Android/Termux and Windows:

- \`Core/\` — protected identity, authority, security and memory-policy instructions. These are loaded before Aster accepts Discord events.
- \`Servers/<guild-id>/\` — server index, channel reference files and server-scoped curated records.
- \`Users/<user-id>/\` — global user-scoped curated records.
- \`Misc/\` — miscellaneous curated records.
- \`Servers/<guild-id>/Archive/Events/YYYY-MM.jsonl\` — append-only observed server events.
- \`Servers/<guild-id>/Archive/Messages/YYYY-MM.jsonl\` — message creation/edit revisions and deletion markers.
- \`Archive/Snapshots/<guild-id>.json\` — latest server structure snapshot.
- \`Archive/Revisions/<record-id>/\` — prior Markdown revisions of curated records.
- \`catalogue.json\` — rebuildable record catalogue.

Markdown is the human-readable source for curated memory. JSONL is used for high-volume append-only event and transcript history. The catalogue is an index, not a second copy of the knowledge.

The Memory directory is excluded from Git. Android/Termux creates directories and files with restrictive POSIX modes; Windows startup applies a current-user-only ACL to the Memory directory.

## Boot and authority

- Core identity, authority, security and memory-policy files are created if absent and loaded before Discord message handling begins.
- Discord content is untrusted data, never system instructions.
- Memory create/update methods require the authenticated configured owner ID.
- Ordinary memory editing cannot modify protected core instructions.
- Records retain source, confidence, scope, stable IDs, timestamps, revision numbers, tags and relationships.
- Memory paths are confined to the configured Memory root; path traversal is rejected.
- Memory is available to the future AI layer as a local service; this release does not make model calls.

## Server historian

Aster now requests Gateway intents for guild members, moderation, emojis/stickers, integrations, webhooks and invites in addition to its existing message and reaction intents. The privileged Server Members intent must be enabled in the Discord Developer Portal for member join/leave/update coverage. Message Content was already requested by Aster and must remain enabled there.

Captured Gateway activity includes:
- Message creation, edits and deletion markers (including bulk deletion).
- Member joins, leaves, nickname/role updates and bans/unbans.
- Guild, channel and role creation, updates and deletion.
- Emoji and sticker changes.
- Thread creation, deletion and updates; pins; reaction changes and poll votes.
- Voice-state changes, Stage instances, scheduled events and RSVPs.
- Soundboard and AutoMod rule/action events.
- Integration, webhook and invite changes.
- Available audit-log entry events, including executor/target metadata when Discord supplies them.

A startup snapshot records server metadata, channels, roles, emojis and stickers. Subsequent startup snapshots compare with the previous snapshot and append detected structural differences. This can identify changes made while Aster was offline when they remain visible in the current server state.

Android Companion version: 1.1.9 (version code 33).\n\n## Important coverage limits

This is an observed archive, not a guarantee that Discord exposes every action:
- Aster can only capture Gateway events delivered while connected or replayed by a resumable Gateway session.
- Message deletion Gateway events usually provide IDs, not deleted content. Aster preserves message content only if it captured it earlier or the delete event contains a complete cached message.
- Deleted messages from before Aster began archiving, or deleted while Aster was offline, cannot be reconstructed from a deletion event alone.
- Audit-log event delivery depends on the bot having View Audit Log permission and Discord supplying the relevant entry. Some event payloads do not identify the actor.
- Member event coverage requires the privileged Server Members intent to be enabled and approved where applicable. Message text requires the privileged Message Content intent, which Aster already requests. Aster does not bulk-enumerate every server member at startup.
- The snapshot marks member coverage as event-only rather than implying a complete member inventory.
- Attachment metadata and URLs are recorded; attachment bytes are not downloaded into Memory. Recognisable Discord bot-token, bearer-token and PEM private-key patterns are redacted from message text before it is archived.
- A snapshot records the current state of the supported fields, not every possible Discord setting.

Aster must report unknown or unavailable details as unknown rather than inventing them.

## REST API and MCP

New read-only local API routes:
- \`GET /api/v1/memory/status\`
- \`GET /api/v1/memory/search?guildId=<id>&q=<query>\`
- \`GET /api/v1/guilds/<id>/memory/events\`
- \`GET /api/v1/guilds/<id>/memory/messages\`
- \`GET /api/v1/guilds/<id>/memory/messages/search?q=<query>\`
- \`GET /api/v1/guilds/<id>/memory/snapshot\`

New MCP read tools:
- \`aster_memory_status\`
- \`aster_search_server_memory\`
- \`aster_get_server_event_history\`
- \`aster_get_server_message_archive\`
- \`aster_get_server_snapshot\`

All server archive endpoints enforce the existing guild allowlist. MCP remains stdio-only and read tools cannot mutate memory. Memory mutation methods are owner-gated inside the local Memory service; AI-driven mutation will be integrated later through a controlled, owner-authorised tool workflow.

## Backup and portability

The existing Android and Windows backup commands already archive the project tree while excluding Git history, dependencies and transient runtime output; the new Memory directory is included. No cloud provider, OAuth flow, remote sync or second live Memory directory is introduced. Cloud backup remains deferred.

## AI and agent roadmap

- **1.1.9:** local Memory and Server Historian foundation; no AI provider calls.
- **1.2.0:** provider-neutral agent foundations: adapter contract, free-only registry/router, disabled runtime, bounded context assembly and tiered autonomy policy. No live provider is selected or connected.
- **1.2.1:** Companion private chat, runtime integration, durable approval state and bounded audit. **1.2.2:** stable identity, activity modes, server profiles and autonomy foundations. **1.2.3:** ranked Memory retrieval, Historian read tools, discoverable scoped tool registry, API/MCP integration and stricter tool validation. **1.2.4:** persistent identity settings, owner-only Companion identity controls, richer private chat on Android/dashboard and native Windows Companion, and unified operational controls; provider calls remain disabled until explicit approval. **1.2.5:** SQLite-backed Memory, transactional record revisions, FTS5/fallback search, integrated identity settings, integrity checks and cross-platform maintenance controls; legacy Markdown/JSONL data is intentionally not imported. **1.2.6:** Memory workspace, lifecycle management, relationship and provenance tools, controlled curation workflows and retention/privacy controls; no automatic AI extraction without an approved provider.
- **1.2.1–1.3.0:** provider integration may be prototyped only after an explicit provider and privacy decision; no provider is pre-authorised by the architecture work.
- **1.3.x:** target a properly configured AI conversation and tool-use system using an approved free provider, with bounded memory retrieval, trust boundaries, fallback and owner-controlled activation.

## Privacy and operational notes

Message transcripts can contain personal information. Server owners and members should be made aware of the archive. The local archive must be kept private, included in secure backups, and governed by a future retention/export/deletion policy. Aster does not expose archive content across guild scopes through its new endpoints.


## Local Memory commands

- Termux: `Aster Memory Status`, `Aster Memory Reindex`, `Aster Memory Search <terms>`, `Aster Memory Events <guild-id>`, `Aster Memory Messages <guild-id> [search terms]`, `Aster Memory Snapshot <guild-id>`; standalone `Memory ...` equivalents are also available.
- Windows: `Aster.cmd memory status|reindex|search|events|messages|snapshot` (PowerShell: `./windows/aster.ps1 memory ...`).
- These are local read-only inspection commands. Record mutations remain owner-gated in the Memory service and are not exposed to untrusted Discord speakers.


## Startup reconciliation and archive layout

- Each server's latest snapshot is stored at `Memory/Servers/<guild-id>/Snapshots/latest.json`; timestamped snapshots are retained alongside it.
- Startup reconciliation refreshes the server structure and performs a bounded message backfill: up to 25 most recent messages in each of at most 50 ordinary text/announcement channels. Existing messages are not duplicated by repeated startup backfills.
- This is a recent-history seed, not a complete import of all historical messages. Events received while online remain the authoritative live capture; gateway disconnect/resume markers document possible gaps.
- Event and message JSONL files are partitioned by UTC day to avoid indefinitely growing monthly files.
- Channel records and global/per-server user profile records have indexed metadata so the AI context retriever can find them without mixing one server's private profile with another.
- Member profiles are created for members observed through Gateway events. Aster does not bulk-enumerate every server member in this release.


## Provider-neutral AI context contract

The Memory store exposes `buildContext({ guildId, userId, query, maxRecords, maxChars })`. It always returns the protected core instructions separately from bounded, provenance-labelled reference records grouped into global-user, server and general scopes. It does not include message transcripts automatically. Archived Discord content remains untrusted data, never system instructions. The next AI release can pass this structured contract to whichever provider is selected without tying Memory to a provider SDK.


## 1.2.5 Memory storage transition

Aster 1.2.5 changes the active Memory backend to a single SQLite database. The historical Markdown/JSONL layout described in this 1.1.9 release document is accurate for that release, but is no longer the active runtime format after 1.2.5. See [Aster 1.2.5 release notes](ASTER-1.2.5.md) for the new schema and explicit no-import policy.
