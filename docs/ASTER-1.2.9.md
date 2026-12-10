# Aster 1.2.9 — durable tasks and runtime thoughts

## Release intent

Aster 1.2.9 adds durable task-state foundations and a separated runtime-thought archive. Android/Termux remains the primary platform; Windows remains supported. The existing SQLite Memory database is preserved without schema changes.

## Durable agent task journal

- Stores bounded task records in `Memory/Tasks/tasks.json`, separate from the authoritative SQLite Memory database.
- Supports queued, running, waiting-approval, paused, completed, failed and cancelled states.
- Stores bounded plans of up to 25 steps, per-step attempts, replay-safety declarations and explicit checkpoints.
- Applies task-level and step-level idempotency keys to prevent accidental duplicate creation and to describe safe recovery boundaries.
- Retains a bounded history of 200 tasks and limits concurrent active/interrupted tasks.
- Uses atomic file replacement, restrictive local file permissions and credential-pattern redaction.
- Corrupt or unsupported task data is not silently replaced.

### Recovery rules

- A task found running after restart is marked interrupted.
- Any running step is marked interrupted and requires review.
- Interrupted work is never replayed automatically.
- Resume requires an explicit approval signal and is permitted only when every interrupted step is marked replay-safe and has an idempotency key.
- Uncertain or side-effecting steps remain blocked for manual review. A task record is a journal, not permission to execute an action; normal authority, autonomy-policy and execution-time permission checks remain mandatory.

## Runtime thoughts and ideas

Aster creates these local folders on startup:

```text
Memory/
├── Core/
│   └── Thoughts/
│       └── Runtime-<session>.md
└── Misc/
    └── Ideas/
        └── <idea>.md
```

- Each runtime has one Markdown archive with separate **Idle thoughts** and **Tasked thoughts** sections. The file is created only after Aster actually receives a generated thought; an AI-disabled runtime creates no empty thought archive.
- Every generated idle thought and every successful AI task output is captured automatically by Aster. The model does not need to call a save tool, request a save, or remember to archive anything.
- Each thought is written to disk immediately; a 15-second checkpoint remains as a recovery safeguard, and graceful shutdown writes a final snapshot.
- If no AI generator is active, no idle thoughts or AI-task thoughts are generated and nothing is written to `Core/Thoughts`. Task journal records remain separate under `Memory/Tasks`.
- Only generated outputs are archived, not hidden internal reasoning, raw prompts or full conversation transcripts.
- Ideas saved for later consideration are separate Markdown files in `Memory/Misc/Ideas`.
- Aster may append entries to its own current runtime archive, but it has no archive edit/delete operations and cannot rewrite or remove previous Core thought files. Core identity, authority, security and memory policy remain creator-controlled.\n- Aster can manage the non-authoritative Ideas collection: create, revise, categorize and archive ideas. Archiving is non-destructive; idea files are retained. Ideas never grant permission to act.
- Files are created with restrictive permissions; symlink and non-regular-file targets are rejected.

## Idle generation and proactive communication

The idle scheduler is included but remains disabled by default. It requires an explicitly configured generator and authenticated owner activation. No AI provider, model call, background generation, paid service or unsolicited Discord message is enabled by this release.

A future provider-enabled release may supply the generator. Any generated idle thought or proposed conversation must remain subject to configured privacy scopes, channel allowlists, autonomy policy and execution-time permission checks. The default output of idle thinking is a saved thought or idea, not a sent message.

## Privacy and authority boundaries

- Core protected instructions remain creator-controlled.
- `Core/Thoughts` is a data archive despite its location under Core; it is never loaded as operating instructions.
- `Misc/Ideas` is a non-authoritative idea collection.
- The archive never stores hidden chain-of-thought. It stores generated idle-thought text and successful task outputs that Aster captures automatically.
- No existing SQLite records are migrated, reset, deleted or rewritten.
- No new dependencies, model calls, paid services, cloud sync or autonomous Discord administration are introduced.

## Validation targets

- Task lifecycle transitions, bounded plans, idempotency, persistence and restart recovery.
- No automatic replay after interruption; explicit resume only for replay-safe idempotent steps.
- Thought archive separation, periodic checkpointing, shutdown save, redaction and path/symlink safety.
- Idle scheduler remains inert without an approved generator and explicit owner activation.
- Existing JavaScript syntax, unit, API/MCP, dashboard, Memory, Termux and Windows regression suites.
- Android/Windows package and release workflows remain unchanged unless separately required by release validation.

## Installation and data safety

The current `Memory/aster-memory.sqlite` remains untouched by this release. The new task journal and thought files are additional local files under `Memory`. GitHub changes do not update the local Termux checkout or install the Companion APK; use the normal Aster update flow after the pull request is reviewed and merged.
