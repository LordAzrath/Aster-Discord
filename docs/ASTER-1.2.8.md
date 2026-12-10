# Aster 1.2.8 — Historian and Memory Intelligence

## Release intent

1.2.8 improves the reliability and usefulness of the local SQLite Historian and Memory curation workflow. It is a consolidated update built on the current \`main\` branch. The 1.2.7 maintenance, updater-preservation and Publicity commits are already ancestors of this release and remain in Git history; they are not replayed or cherry-picked.

## Historian timeline and coverage

- Adds a merged, bounded timeline of captured server events and message revisions.
- Supports allowlisted guild scope, optional channel filtering, ISO time bounds, ascending/descending order and bounded result sizes.
- Adds actual per-guild capture counts for events, distinct event types, message revisions, distinct messages, deletion markers and latest structural snapshot.
- Adds REST routes and MCP read tools for timeline and coverage.
- Captures thread membership update events when Discord delivers them.

The timeline is a view over what Aster has actually captured, not a guarantee of complete Discord history. Gateway downtime, missing privileged intents, inaccessible channels, permissions and Discord's event payloads can leave gaps. Startup reconciliation remains bounded to at most 25 recent messages in each of at most 50 ordinary text/announcement channels. Attachment metadata/URLs are recorded; files are not downloaded. Deleted content is available only if captured before deletion or supplied in a cached event object.

## Deterministic Memory Intelligence

- Recognises explicit owner-authored cues such as “Aster, remember that…”, “keep in mind that…”, “save this to memory: …” and “my preference: …”.
- Creates pending proposals in the existing owner-only Memory review queue.
- Private owner DMs produce owner-global proposals; owner messages in allowlisted servers produce server-scoped proposals.
- Every candidate carries source message/channel/time provenance and a confidence label.
- Non-owner messages, bot/webhook messages, unallowlisted servers, non-DM private/group contexts, ordinary uncued messages and credential-like content are excluded.
- Approving a proposal writes through the existing Memory Workspace service and preserves the supplied provenance source. Rejection leaves durable Memory unchanged.

This is deterministic cue detection, not natural-language understanding or AI extraction. It does not infer relationships, personalities or facts from ordinary conversation. No candidate is automatically promoted, and no existing Memory record is silently changed or deleted.

## Security, cost and platform boundaries

- Memory remains local in the existing SQLite database. No schema migration or database replacement is required.
- Existing server/user/global scope checks and owner authority remain in force.
- REST and MCP access remain local/stdio and read-only for the new Historian tools.
- No AI provider, model calls, paid services, paid fallback, cloud sync or autonomous Discord administration.
- Android Companion version 1.2.8, version code 41; Windows Companion version 1.2.8.
- Repository CI adds a full-history Gitleaks scan. Gitleaks is a useful automated detector, not proof that all secrets or external copies have been found.

## Validation targets

- Historian timeline ordering, channel/guild isolation, time bounds, deletion markers and coverage statistics.
- Explicit owner cue recognition, review-only behavior, provenance, DM/server scope, deduplication and credential rejection.
- Existing SQLite integrity, Memory Workspace, context, API/MCP, command and cross-platform regression suites.
- Gitleaks full-history scan, production dependency audit, JavaScript syntax checks, Android debug/signed APK, Windows Companion and portable package checks.

## Data and installation

The existing \`Memory/aster-memory.sqlite\` is preserved. No data migration or reset is performed. GitHub merges do not update the local Termux checkout or install the Companion APK; use the normal Aster update flow and verify locally.
