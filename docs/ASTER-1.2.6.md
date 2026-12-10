# Aster 1.2.6 — Memory Workspace and curation foundations

## Release purpose

1.2.6 turns the SQLite Memory engine introduced in 1.2.5 into an owner-usable workspace. The release keeps the existing local SQLite database and extends it with a scoped browsing, editing and review surface. No data migration or new storage dependency is required.

## Memory Workspace

The local Dashboard now includes a dedicated Memory navigation entry. The workspace supports:

- Browse active or archived records in General, owner-global User, or one allowlisted Server scope.
- Search active records using the existing ranked SQLite/FTS search.
- Inspect complete record content, type, tags, confidence, source, timestamps and revision number.
- Create and edit curated records.
- Archive and restore records without deleting their revision history.
- Inspect bounded revision history.
- Link records and inspect linked records, with scope validation inherited from the SQLite Memory engine.
- Detect same-title duplicates and possible conflicts within the selected scope.
- Queue a proposed merge for owner review; merge keeps the source record archived with its content and revision history intact.
- Browse and review pending Memory change proposals.

The interface is served from the local dashboard origin and uses its per-session bearer token. Mutating requests require same-origin JSON requests, rate limiting and an authenticated configured owner. It does not expose a public or LAN listener.

## Workspace service and privacy

The new memory-workspace service provides a platform-neutral owner-gated service layer. It enforces:
- Server records are visible only when their guild is on Aster's allowlist.
- Global user records are limited to the authenticated owner profile.
- General records remain separate from server and user scopes.
- Cross-server and server/global-user relationships remain prohibited by the underlying Memory store.
- Record lookup, relationship expansion and history inspection are checked against the current authorised scope.
- Archived records are explicitly selected and cannot appear in normal active browsing.
- Credential-shaped bearer strings, Discord bot tokens and private-key blocks are redacted from Memory Workspace body writes and queued proposals.

The SQLite store now supports bounded listing of archived records and explicit archived-record retrieval for restoration. Existing callers continue to default to active records.

## Controlled curation and review queue

Owners can submit create, update, archive and merge proposals to a persistent local review queue. Each proposal has an ID, action, target, payload, creation time and review status. Approving a proposal applies it through the same owner-gated Memory service; rejecting it preserves a review outcome. The queue is stored in the existing SQLite app_settings table and retains a bounded recent history.

Duplicate detection is deliberately conservative: it groups exact normalised title matches and labels differing content as a possible conflict. It does not claim that either version is correct. A merge appends the source content with a provenance marker, links the records, and archives the source last; both records and their revision histories remain recoverable.

Memory search now uses a transparent ranking model: lexical match strength, a gradual 180-day freshness contribution, confidence level, and source provenance. Results expose a score breakdown and matched terms so retrieval can be inspected and tuned. Freshness influences ordering but never deletes or hides old records. The bounded agent context carries this retrieval explanation alongside the record, while preserving the rule that Memory is reference data, not operating instructions.\n\nThe context builder now expands directly linked records after its relevance-ranked matches, within the same bounded record/character budget. It labels linked records separately and rechecks guild/user scope before inclusion; linked records remain reference data, never instructions.\n\nThe queue is a manual curation mechanism. Aster does not generate proposals from Discord messages or infer facts automatically in this release. Discord messages remain untrusted reference material and cannot write Memory or modify Core instructions.

## Version metadata

- Node package/API version: 1.2.6.
- Android Companion: 1.2.6, version code 39.
- Windows Companion: 1.2.6.

## Validation targets

CI must verify:
- Workspace scope isolation, pagination, create/update, relationships, archive/restore, history and review-queue behaviour.
- Dashboard API same-origin/owner checks and end-to-end Memory Workspace routes.
- Existing SQLite, Historian, context assembly and autonomy tests.
- JavaScript syntax and repository checks.
- Production dependency audit.
- Android debug Companion build.
- Windows Companion build and portable package assembly.

## Deliberately deferred

No AI provider is registered and no model calls are made. Automatic AI memory extraction, semantic embeddings, automatic personality inference, conflict-resolution automation, retention scheduling, cloud backup and external database adapters remain disabled or deferred. Manual review proposals do not imply that Aster is autonomously learning from Discord.
