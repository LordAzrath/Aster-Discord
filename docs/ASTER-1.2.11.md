# Aster 1.2.11 — Convenience and capability expansion

## Release intent

1.2.11 is the final large pre-AI feature programme. It tracks 110 small capabilities: the 80-item accepted feature list plus 30 convenience additions. Implement in tested slices; do not treat a listed feature as shipped until it has a working implementation, permission boundary, tests and user-facing documentation.

No AI provider, model call, paid service, cloud dependency or autonomous source modification is introduced. The existing SQLite Memory database, task journals and thought archives must be preserved. Existing Core authority and action approval boundaries remain unchanged.

## Scope: 110 features

### Original 80 accepted ideas

The original 80 are tracked in the 1.2.11 planning record from the preceding release discussion and grouped into Memory/knowledge, identity, tasks, Discord interaction, server intelligence, events/scheduling, Android Companion and AI preparation. The release will reuse existing foundations rather than duplicate them.

### 30 convenience additions (items 81–110)

81. Command aliases.
82. Bounded command history.
83. Favourite commands.
84. Command autocomplete.
85. Command examples.
86. Safe command-chain parsing (parsing only; no implicit execution).
87. Compact quick status.
88. Recent action summaries.
89. Repeat-last-command preview.
90. Unambiguous argument shortcuts.
91. Quick Memory creation.
92. Non-destructive Memory copying.
93. Memory tag editing.
94. Revision comparison.
95. Exact Memory ID/title lookup.
96. Collection shortcuts.
97. Selective Memory export.
98. Discord message-link recognition.
99. Discord timestamp conversion.
100. Safe user/role/channel mention formatting.
101. Reaction presets.
102. Channel information shortcut.
103. User information shortcut.
104. Discord permission preview.
105. Role hierarchy preview.
106. Task creation from message references.
107. Task reference attachments.
108. Task result copying/package.
109. Task snoozing.
110. Action dry-run previews.

## Implemented slices

### Slice 1 — utility and command convenience foundations

- Added src/services/convenience-kit.js with strict Discord message URL parsing, Discord timestamp formatting and validated user/role/channel mention formatting.
- Added an owner-controlled command alias registry with bounded names/targets, persistence through the existing settings adapter, and refusal of obvious destructive/arbitrary-execution targets.
- Added owner-controlled favourite commands, bounded recent command history, safe command-chain parsing (parse only; never executes commands), compact status shaping, task progress calculation and bounded task result packages.
- Added three read-only local tools: utility.discord_timestamp, utility.discord_mention and utility.discord_message_link. Mention tool results explicitly disable automatic mention parsing.
- Added owner-managed reaction presets, a small built-in command-example catalogue and contextual argument shortcuts for me, here, today and yesterday. Contextual shortcuts fail closed when the required user/channel ID is unavailable.
- Added focused unit tests for validation, owner gating, persistence, bounds, URL parsing, task summaries and utility tool exposure.
- Command history is session-local; it is not written to owner-only settings as a synthetic system actor.
- Extended durable tasks with optional labels, categories, deadlines, milestones, comments and safe external/reference links. Older task journals are normalised additively in memory and persisted only when another existing recovery/normalisation write occurs; no schema version bump or task history reset.
- Exposed task detail edits, comments and reference attachment through owner-authenticated agent-runtime methods. References accept only http(s) or aster: URIs; local filesystem paths are rejected.
- Added tests for task metadata bounds, persistence, reference validation and compatibility defaults.
- Added read-only Discord channel summaries, effective channel permission previews and role-hierarchy previews. These inspect current allowlist and Discord permissions but never mutate Discord; real actions must still recheck permissions at execution time.
- Added tests for channel visibility, denied permissions, role hierarchy and allowlist boundaries.
- Added owner-only Companion API access for aliases, favourites, reaction presets, bounded command history, command examples and parse-only command chains. Alias management and local terminal invocation are available; Companion screen controls remain outstanding.
- Added owner-only scoped Memory API operations for quick creation, exact-ID reads, tag/metadata edits, revision history, non-destructive same-scope copying and selective export of 1–100 explicitly selected records. Copies retain the source record ID and prior provenance in their source metadata.
- Added owner-only task API operations for creation, detail edits, comments, safe references and bounded result packages. Task creation accepts explicit references; no Discord content is fetched automatically from a message URL.
- Exposed the existing Discord role-hierarchy preview through the read-only local API and documented it in OpenAPI. It does not change role permissions or positions.
- Added owner-controlled task snoozing. A future snooze timestamp hides the task from the default queue; it reappears automatically in listings once due, without a background scheduler. Owners can include snoozed tasks or clear a snooze explicitly.
- Added an owner-only action payload preview endpoint. It validates and describes a proposed Discord action without creating a pending proposal or executing anything; it explicitly does not replace live permission checks in the proposal/approval path.
- Added local terminal `channel` and `member` read-only shortcuts. Channel lookup uses the existing allowlist/visibility checks; member lookup requires an allowlisted guild and fetches only the explicitly requested member.
- Documented the new endpoints in the local OpenAPI description. These are authenticated API integrations, not yet Companion screen/UI controls. Reaction presets are managed but are not automatically applied, and command history is recorded only when a caller submits an outcome; it is not silently inferred from every command.

### Slice 2 — owner-authenticated Companion API exposure

- The local API now receives the existing convenience service and Memory Workspace instance; no parallel store or new database was introduced.
- Convenience settings are accessible only to an authenticated owner using an Android or Windows Companion credential. Writes retain the API's existing scoped credential requirements.
- Memory listing, creation, update, history, copy and export operations enforce the existing owner and privacy-scope checks. Export requires explicit IDs (1–100); copy stays in the source privacy scope and records source provenance.
- Durable task creation, metadata editing, comments, references and result packaging are exposed through the owner-only Companion API. Reference validation continues to reject local filesystem paths.
- Command-chain parsing returns parsed segments with an explicit not-executed status. It never runs the chain.
- The Termux/local terminal now exposes alias list/add/remove and resolves saved aliases through the existing command dispatcher. Built-in command names are reserved, lifecycle-changing targets are rejected, and aliases inherit the same underlying command checks.
- The terminal exposes favourite list/add/remove, bounded command history, timestamp formatting, mention formatting and message-link parsing. Terminal command outcomes are added to the session-local history automatically.
- Added terminal command-name autocomplete, built-in command examples and a repeat-last-command preview. The repeat command is preview-only and never re-executes a previous action.
- Added explicit `me`, `today` and `yesterday` shortcut resolution in the terminal; `here` fails closed because the terminal has no active Discord channel context.
- These endpoints are API capabilities only; Android/Windows Companion screens and ordinary command-router invocation remain separate work.

## Release-wide safety and compatibility

- No tool in this release can run arbitrary shell commands or bypass existing Discord proposal/approval paths.
- Message-link parsing extracts identifiers only; it does not fetch message content or bypass server/channel allowlists.
- Mention formatting never sends a mention; callers must continue to use allowedMentions: { parse: [] } for sends.
- Aliases are data, not permissions. Resolution must still pass through the ordinary command router and authorization checks.
- Command chains are bounded and parsed only. Each action must be separately validated; no implicit batch side effects.
- Memory exports and copies must preserve privacy scope and provenance.
- Task references must be bounded and safe; no filesystem URI exposure.
- Every Discord action rechecks current permissions at execution time.
- AI/provider activation remains deferred to 1.3.x.

## Validation gates

- Run Node syntax checks and the full automated test suite.
- Test storage compatibility against existing SQLite settings and old task journals.
- Test owner/non-owner access, malformed IDs/URLs, malicious command strings, mention suppression, and command-chain bounds.
- Run Android and Windows Companion workflows for the final release commit.
- Update public help and docs only for implemented functionality.

### Slice 4 — dashboard controls and completion of recorded convenience items

- Connected the existing dashboard to owner-only aliases, favourites, reaction presets, bounded command history, repeat preview, parse-only command chains and recent action audit summaries. Controls use the same in-memory/settings-backed convenience service as the local terminal; no parallel store was created.
- Added explicit manual application of a selected reaction preset to one explicitly selected message. The owner must choose the preset, channel and message and confirm before the dashboard applies reactions. Automatic reactions to incoming messages remain disabled; no unsolicited message reaction policy was invented.
- Added a live action preview that validates the action payload and reads the current allowlisted channel, target message where required, bot ownership where relevant, and effective permissions. It creates no proposal and executes nothing. Approval/execution still rechecks state.
- Added Memory Workspace copy, revision comparison, exact-ID opening, scope shortcuts and selective export controls. Copies remain separate records in the same privacy scope and retain source provenance. Exports require 1–100 explicitly entered IDs and do not delete or move records.
- Added tests for Memory copy/comparison, dashboard convenience controls and live Discord previews. Tests remain unrun until the implementation phase is declared complete.
- The original 80 accepted ideas are still not individually reconciled in the planning record; the current repository documentation only records their broad categories. They cannot be marked complete until the original numbered scope is recovered and checked against the implementation.

### Slice 3 — final implementation pass

- Exposed the existing effective channel-permission preview through a read-only API endpoint scoped to an allowlisted guild and a channel that actually belongs to that guild. Supported previews are view, send, react, manageMessages, createThreads and manageChannels; every result is explicitly a snapshot and real writes still recheck permissions.
- Added local terminal `permission-preview <channelId> <action>` for checking one current channel permission without changing Discord.
- Added local terminal reaction-preset management (`reaction-preset list`, `add`, and `remove`) so saved owner-controlled presets are accessible without a Companion UI. Presets remain stored data; they do not automatically react to messages or execute reaction actions.
- Added a regression test for guild/channel mismatch in permission previews. Tests remain intentionally unrun until the implementation phase is declared complete.
