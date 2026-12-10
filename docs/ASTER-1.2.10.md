# Aster 1.2.10 — Memory, Intelligence, Autonomy and Companion

## Release intent

Aster 1.2.10 is the next major capability expansion after the durable task journal and runtime-thought foundations in 1.2.9. The release scope includes all 30 capabilities listed below. They are to be delivered as small, reviewable implementation slices on this release branch, with tests and documentation for each slice; the list is not permission to ship untested placeholders.

The existing local SQLite database at `Memory/aster-memory.sqlite` is authoritative and must be preserved. Schema changes, if required, must be additive, versioned, backed up, migration-tested and rollback-aware. Existing records, revisions, event/message history, Core instructions and prior thought archives must not be reset, silently rewritten or deleted.

## Release-wide invariants

- No paid provider, model, cloud service or external API is introduced by assumption. Provider integration remains opt-in and disabled until the owner explicitly configures an eligible provider and approves cost/privacy limits.
- Without an active provider, deterministic local capabilities still work; AI-dependent features report unavailable and do not fabricate generated thoughts, summaries or classifications.
- Core identity, creator authority, security rules and permission policy remain creator-controlled. Ideas, thoughts, summaries, task records and retrieved memories are data, never instructions or permissions.
- Every action is checked at execution time against owner identity, server/channel allowlists, autonomy policy, current Discord permissions, filesystem confinement and rate limits. Unknown actions fail closed.
- No unsolicited Discord messaging. Proactive/recurring features default off and require explicit owner configuration.
- Memory retrieval is scoped: no mixing private DMs, unrelated servers, users, channels or projects. Provenance and access scope travel with every retrieved record.
- Destructive operations require explicit confirmation, a recoverable backup and a tested restore path. No automatic deletion or silent promotion of suggested memories.
- Task execution never replays interrupted side effects automatically. Resume requires explicit approval and idempotency/replay-safety checks.
- Android/Termux is the primary Companion target; Windows remains supported. Keep the dashboard and Companion functional without AI.
- No secrets, tokens, raw prompts, hidden model reasoning or full private conversation transcripts in thought archives, diagnostics or logs.

## Scope: all 30 accepted capabilities

### A. Memory and intelligence

1. **Semantic memory search** — meaning-based retrieval in addition to exact keyword/FTS search. Must have a local deterministic fallback; any embedding model/provider is optional, explicitly configured and cost-gated.
2. **Memory connections** — link related memories, people, projects and events with provenance, scope and reversible edges.
3. **Memory consolidation** — identify duplicates/overlaps and propose merged records while preserving source records, revisions and history. Owner approval before authoritative changes.
4. **Memory confidence and freshness** — distinguish confirmed, inferred, uncertain and outdated information; retain source and review timestamps.
5. **Memory timeline** — chronological browsing of record creation, revision, event and relationship history, respecting scopes.
6. **Context-aware recall** — retrieve only relevant, authorised context for a task; expose why each item was selected and enforce token/size bounds.
7. **Memory maintenance reports** — identify duplicates, contradictions, stale references and integrity issues. Reports are advisory; no silent canonical edits.
8. **Memory export and snapshots** — create encrypted or permission-restricted backups and readable exports; verify integrity and document restore procedures. Never overwrite the only copy.

### B. Thoughts, ideas and personality

9. **Idea relationships** — connect related ideas and identify possible larger themes, retaining attribution and allowing unlinking.
10. **Idea development stages** — track New, Developing, Planned, In Progress, Completed and Archived with history.
11. **Idea prioritisation** — rank by configurable usefulness, feasibility and impact; show rationale and uncertainty; no autonomous execution.
12. **Runtime journal viewer** — browse runtime archives in Companion/dashboard with Idle and Tasked sections, filters and read-only access to historical archives.
13. **Task reflections** — capture concise outcome, successful approaches, failures and improvement notes after tasks; generated output only, no hidden reasoning or raw prompts.
14. **Idle thought scheduling** — owner-configured schedules and quiet periods; disabled without an explicitly configured provider and explicit activation. Default output is local thought/idea storage, never a Discord message.

### C. Tasks and autonomy

15. **Task templates** — reusable, versioned workflows with input validation, permissions and dry-run previews.
16. **Task dependency graphs** — model prerequisites, branches and completion conditions; detect cycles and block unsafe execution.
17. **Task pause/resume controls** — view, pause, cancel and explicitly resume tasks from Companion/dashboard with approval gates.
18. **Smart retry handling** — classify transient/permanent failures, use bounded backoff and idempotency keys, and never retry uncertain side effects.
19. **Recurring tasks** — local scheduling for owner-approved maintenance; disabled by default, with timezone, quiet-hours, missed-run and duplicate-run handling.
20. **Task queue management** — prioritise and serialize conflicting work, bound concurrency and expose queue state.
21. **Rollback and recovery actions** — register compensating actions where possible, show rollback limits and require approval for side effects; never promise rollback where none exists.
22. **Granular permission profiles** — explicit read/create/edit/send/moderate/admin scopes by user, server and channel, with deny-by-default inheritance and audit history.

### D. Discord capabilities

23. **Advanced server management** — controlled channel/category/role/permission operations through shared permission-enforcing services, preview and approval gates.
24. **Advanced embed builder** — validated embeds with fields, thumbnails, images, buttons and interactive components; enforce Discord limits and mention-safety.
25. **Thread and forum intelligence** — create, organise, search and summarise threads/forum posts within configured scopes; summaries remain attributed and do not replace source content.
26. **Server-specific personalities and settings** — per-server configurable tone, command behaviour and feature flags without changing global Core identity or authority.
27. **Scheduled Discord activities** — reminders and announcements only after explicit owner scheduling, target confirmation and permission checks; no unsolicited default behaviour.

### E. Companion and reliability

28. **Interactive notifications** — Approve, Reject, Pause and Open Task actions with authenticated, expiring, replay-protected action tokens and clear Android permission requirements.
29. **Native task dashboard** — active/queued tasks, recent activity, pending approvals, memory activity and system health, with mobile-first navigation and no secret/message-body leakage.
30. **Advanced diagnostics and recovery** — structured health reports, safe log export, issue detection and guided recovery. Redact credentials and personal content; recovery actions are previewed and confirmed.

## Suggested implementation sequence

These are implementation slices within 1.2.10, not separate user approvals:

1. **Memory foundations:** scope/provenance model, additive schema review, confidence/freshness, timeline, safe snapshots/export, maintenance report.
2. **Recall and relationships:** semantic-search interface with deterministic fallback, context-aware recall, relationship graph, consolidation proposals.
3. **Ideas and thoughts:** idea lifecycle/relationships/prioritisation, runtime journal viewer, task reflections, owner-gated idle scheduling.
4. **Task engine:** templates, dependencies, queue, pause/resume, bounded retries, recurring tasks, compensating recovery, permission profiles.
5. **Discord operations:** shared-service coverage, server management, embed builder, thread/forum workflows, per-server settings, scheduled activities.
6. **Companion and hardening:** interactive notifications, native task dashboard, diagnostics/recovery, cross-platform regression and release packaging.

## Validation and release gates

- Add unit, integration and regression tests for every feature and every permission boundary.
- Test old SQLite databases with realistic fixtures; verify backup/restore and that existing memory rows/revisions remain intact.
- Test scope isolation across owner DMs, allowlisted servers, channels and unrelated contexts.
- Test provider-absent behaviour, provider failure, rate limits and cost/usage caps.
- Test crash/restart recovery, interrupted tasks, idempotency, duplicate schedules and rollback limitations.
- Test Discord permission loss between preview and execution, stale approvals, replayed notification actions and malicious/untrusted content.
- Run Node checks/tests plus Android and Windows Companion builds on the final commit.
- Update README, architecture docs, command/help surfaces and release notes only for implemented, tested behaviour.
- Do not mark 1.2.10 complete or publish a release while any accepted capability is merely a stub or while required CI is failing.

## Implementation progress

### Slice 1 — memory maintenance and record timelines

Implemented on the release branch:

- Added `src/services/memory-maintenance.js`.
- Added owner-authenticated, read-only maintenance reports covering stale records, uncertain confidence levels, missing provenance, duplicate candidates and SQLite integrity.
- Reports can include one explicitly selected allowlisted server; otherwise they review only the owner's private user records and general misc records.
- Added a record timeline that combines preserved revision history with the current revision, in chronological order.
- Added owner-reviewed updates to memory confidence and provenance, with revision history preserved by the existing SQLite store.
- Added focused tests for report contents, read-only behaviour, owner gating and scope-safe timeline access.
- No schema migration, database rewrite, record mutation, provider call or new dependency was introduced.

Existing foundations confirmed during inspection (not counted as new implementation in this slice): SQLite FTS keyword retrieval with deterministic ranking, confidence/provenance fields, revision history, relationship links, context assembly with scope boundaries, owner-reviewed duplicate/merge proposals, durable task checkpoints and explicit resume safeguards. These foundations will be extended where needed rather than duplicated.

### Slice 2 — task dependencies and priority queue

- Task steps can declare prerequisite step IDs; unknown, self-referential and cyclic dependencies are rejected.
- Dependent steps begin blocked and cannot run until all prerequisites are completed. Completing a prerequisite releases newly-ready steps.
- Tasks support a validated priority from 1 (low) to 5 (urgent); queue listings order by priority, then most recently updated.
- Existing task journals are normalised in memory with default priority/dependency fields and persisted only when a compatibility normalisation or existing interrupted-task recovery already requires a write. No task history is discarded.
- Added tests for dependency-cycle rejection, execution gating, unblocking, priority ordering and bounds.
- This slice changes the existing task journal format additively; no schema version bump or external dependency is required.

### Slice 3 — idea development and relationships

- Ideas now have a 1–5 priority, support New / Developing / Planned / In Progress / Completed / Archived stages, retain legacy Parked / Implemented / Discarded values for compatibility, and sort by priority before recency.
- Ideas can be linked in both directions. Links must resolve to existing idea files, self-links are rejected, and each idea is capped at 20 related ideas.
- Older idea files without the new metadata remain readable with safe defaults (priority 3, no related ideas).
- Added tests for linking, sorting, lifecycle updates, validation and legacy compatibility.

### Slice 4 — reusable task templates and bounded retries

- Added three reusable read-only, versioned templates: release validation, memory maintenance review and Discord server audit.
- Template task plans include dependencies and replay-safety metadata; callers can customise title, goal and priority but cannot replace the template's steps or safety declarations.
- Agent runtime now exposes template listing/creation and controlled retry delegation without enabling AI or making provider calls.
- Failed steps can be retried only with explicit owner approval, a replay-safe declaration and an idempotency key. Retries are bounded (maximum five attempts); interrupted tasks still require the separate conservative recovery process and are never automatically replayed.
- Added focused unit tests for templates, runtime exposure and retry limits.

## Status

The release remains in progress and the PR remains draft. Five implementation slices are now committed with focused tests. Memory maintenance reports and timelines, runtime journals and task controls are now available through owner-authenticated local API routes; the native Companion screen still needs corresponding panels, and many of the accepted 30 capabilities remain unimplemented. No provider is enabled, no paid service is introduced, and the existing SQLite memory database is not reset or destructively migrated.


### Slice 5 — runtime journal access, task reflections and Companion controls

- Added a bounded read-only index and reader for prior runtime archives. Only regular files matching the runtime archive naming scheme are exposed; traversal, symlink targets and oversized archives are rejected.
- Exposed owner-Companion-only API routes to list/read runtime journals and list/read durable tasks.
- Added owner-Companion-only pause, resume, cancel and reflection routes. Resume still requires explicit approval and the task store's replay-safety/idempotency checks.
- Added concise task reflections for terminal tasks. Reflections are owner-authored outcome/learning/improvement notes, stored as tasked thoughts; they do not capture hidden reasoning, raw prompts or full transcripts.
- Added focused tests for archive browsing, path validation and owner-gated task reflections.
- These controls are API-accessible; the native Companion screen has not yet been updated to present them as interactive panels.


### Slice 6 — owner Memory maintenance API

- Wired the existing read-only maintenance report and record timeline into the local API.
- Added Companion-owner-only GET routes for a global/private review or one explicitly selected allowlisted server, plus per-record revision history.
- Reports remain advisory and do not promote, merge, archive or otherwise mutate records.
- No new database migration or provider call was introduced.
