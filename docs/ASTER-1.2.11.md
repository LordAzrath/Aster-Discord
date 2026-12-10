# Aster 1.2.11 — Convenience and capability expansion

## Release intent

1.2.11 is the final large pre-AI feature programme. It tracks 110 small capabilities: the 80-item accepted feature list plus 30 convenience additions. Implement in tested slices; do not treat a listed feature as shipped until it has a working implementation, permission boundary, tests and user-facing documentation.

No AI provider, model call, paid service, cloud dependency or autonomous source modification is introduced. The existing SQLite Memory database, task journals and thought archives must be preserved. Existing Core authority and action approval boundaries remain unchanged.

## Scope: 110 features

### Original 80 accepted ideas

The complete original numbered list is restored here from the accepted planning discussion. Status notes below describe the current source-level state, not a test-validated release claim.

#### Memory and knowledge

1. **Memory bookmarks** — mark important records so they're easier to retrieve.
2. **Memory categories** — custom categories beyond the existing scope and tags.
3. **Memory aliases** — associate alternative names with the same person, place, project or concept.
4. **Memory pinning** — keep selected records prominent in context assembly.
5. **Memory expiration rules** — optionally give temporary information an expiry date.
6. **Memory reminders** — associate a reminder date with a record.
7. **Memory source references** — link a record to the original message, event or task that produced it.
8. **Memory collections** — group related records into named collections.
9. **Memory annotations** — add owner-written notes to an existing record without replacing its contents.
10. **Memory access labels** — explicitly label records as private, personal, server-shared or generally available.

#### Identity

11. **Custom display name** — allow the owner to configure Aster's preferred name.
12. **Pronunciation dictionary** — store pronunciations for names and unusual terms.
13. **Vocabulary preferences** — configure preferred terminology and phrases.
14. **Response length preferences** — define default short, normal and detailed response styles.
15. **Language preferences** — configure a default language and supported alternatives.
16. **Time-zone awareness** — store the owner's preferred timezone.
17. **Date and time formats** — configurable date, time and calendar formatting.
18. **Per-server identity overrides** — allow Aster's name and behaviour settings to differ between servers.
19. **Interaction preferences** — store preferences for mentions, replies, reactions and notifications.
20. **Identity change history** — record previous identity settings and when they changed.

#### Tasks and workflows

21. **Task labels** — add custom labels to tasks.
22. **Task categories** — group tasks by purpose, such as Discord, Memory or Companion.
23. **Task deadlines** — give tasks optional due dates.
24. **Task milestones** — divide a task into larger named checkpoints.
25. **Task attachments** — associate files and references with tasks.
26. **Task comments** — attach owner-written notes to a task.
27. **Task ownership** — identify whether a task belongs to Aster, the owner or another authorised actor.
28. **Task progress percentages** — calculate progress from completed steps.
29. **Task result packages** — collect outputs, references and completion details into one result.
30. **Task handover** — transfer an unfinished task to another authorised runtime or operator without replaying completed work.

#### Discord interaction

31. **Message bookmarking** — save selected Discord messages into a reference collection.
32. **Message annotations** — attach private notes to saved messages.
33. **Message pin management** — inspect and manage pinned messages with permission checks.
34. **Reaction management** — add and remove reactions through authorised actions.
35. **Message quoting** — construct properly attributed quotes from existing messages.
36. **Message forwarding** — forward selected messages to authorised destinations.
37. **Message scheduling queue** — prepare messages for later delivery, with explicit approval.
38. **Channel topic management** — inspect and change channel topics.
39. **Channel slowmode control** — configure slowmode where permissions allow.
40. **Role assignment presets** — define reusable, owner-approved role assignment combinations.

#### Server intelligence

41. **Server directory** — maintain a structured record of accessible servers and their configurations.
42. **Channel directory** — maintain searchable channel metadata.
43. **Role directory** — store role descriptions, hierarchy and permission summaries.
44. **Member notes** — owner-authored notes about members, scoped to the appropriate server.
45. **Member activity summaries** — aggregate permitted activity information over a selected period.
46. **Server event bookmarks** — save important server events for later reference.
47. **Channel activity statistics** — calculate basic message and activity trends.
48. **Welcome configuration profiles** — store reusable welcome-message and onboarding settings.
49. **Community resource index** — maintain an index of useful channels, links and server resources.
50. **Server configuration snapshots** — save a restorable record of selected server settings before authorised changes.

#### Events, triggers and scheduling

51. **Custom event definitions** — allow the owner to define named events.
52. **Event conditions** — support simple conditions such as channel, role, author or message type.
53. **Event action chains** — execute several approved actions when an event matches.
54. **Event cooldowns** — prevent repeated triggers from firing too frequently.
55. **Event priorities** — determine which event handler takes precedence.
56. **Event history references** — associate a triggered event with its resulting task or action.
57. **Calendar event records** — store events independently of recurring tasks.
58. **Countdown events** — track time remaining until a selected event.
59. **Quiet-hour schedules** — restrict non-essential notifications and scheduled activity during specified periods.
60. **One-time scheduled actions** — schedule a single approved action without creating a recurring task.

#### Android and Companion

61. **Clipboard access** — read clipboard content only after explicit permission and user initiation.
62. **Clipboard write actions** — copy selected Aster-generated results to the device clipboard.
63. **File picker integration** — let the owner select files for Aster to process.
64. **File metadata inspection** — retrieve permitted file names, sizes, types and timestamps.
65. **Share-sheet integration** — send selected Android content to Aster through the system share menu.
66. **Notification history references** — retain permitted notification metadata for owner-requested reference.
67. **Device battery information** — retrieve battery level and charging state.
68. **Network state information** — identify whether the device is connected through Wi-Fi or mobile data.
69. **Local file indexing** — index explicitly selected folders rather than scanning the entire device.
70. **Device action confirmations** — require an explicit confirmation before Companion executes sensitive Android actions.

#### Extensibility and AI preparation

71. **Tool capability registry** — give every available tool a structured description of what it can and cannot do.
72. **Tool usage examples** — store examples of valid tool inputs and outputs.
73. **Tool result references** — let later tasks refer to previous tool results without copying everything.
74. **Tool grouping** — organise capabilities into categories such as Discord, Memory, Files and Android.
75. **Tool availability checks** — determine whether a capability is currently available before attempting to use it.
76. **Provider-independent conversation format** — standardise conversation messages so providers can be exchanged without rewriting Aster's core.
77. **Structured response support** — support validated JSON and other structured outputs from future providers.
78. **AI context budgets** — define limits for how much Memory, history and task information can be supplied to a provider.
79. **AI action proposals** — allow a future provider to propose actions separately from actually executing them.
80. **Provider capability profiles** — record which models support tool calling, structured outputs, image input and other capabilities.

#### Current reconciliation notes

- Existing foundations cover task metadata/comments/references/progress/result packages; server/channel/role directories; notification categories and event history; tool registry and grouping; provider-neutral conversation structure; context budgets; and approval-gated action proposals.
- The final 1.2.11 pass adds durable Memory organisation, identity preferences/history, task ownership/handover, event/calendar/quiet-hours foundations, server intelligence records and summaries, message bookmarks/annotations/quotes, explicit tool-result references, metadata-only free-provider profiles and Android local-device tools.
- The remaining intentionally deferred boundaries are: approved Discord pin/unpin and message-forward actions; channel topic and slowmode mutations; a background scheduler and automatic proposal handoff for scheduled actions; automatic welcome-message and role-preset execution; configuration snapshot restoration; recursive file indexing or file-content transfer; and complete live activity analytics.
- Expiry and reminder fields are metadata only, not deletion or notification schedulers. Scheduled actions, welcome profiles and role presets remain inert until their dedicated approved execution paths exist. Provider profiles are metadata only; no AI calls are enabled.
- Each item must meet its exact acceptance criterion; similarly named foundations are not automatically counted as complete.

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

### Slice 3 — final terminal implementation pass

- Exposed the existing effective channel-permission preview through a read-only API endpoint scoped to an allowlisted guild and a channel that actually belongs to that guild. Supported previews are view, send, react, manageMessages, createThreads and manageChannels; every result is explicitly a snapshot and real writes still recheck permissions.
- Added local terminal `permission-preview <channelId> <action>` for checking one current channel permission without changing Discord.
- Added local terminal reaction-preset management (`reaction-preset list`, `add`, and `remove`) so saved owner-controlled presets are accessible without a Companion UI. Presets remain stored data; they do not automatically react to messages or execute reaction actions.
- Added a regression test for guild/channel mismatch in permission previews. These tests are included in the final suite; the complete 266-test suite now passes.

### Slice 4 — dashboard controls and completion of recorded convenience items

- Connected the existing dashboard to owner-only aliases, favourites, reaction presets, bounded command history, repeat preview, parse-only command chains and recent action audit summaries. Controls use the same in-memory/settings-backed convenience service as the local terminal; no parallel store was created.
- Added explicit manual application of a selected reaction preset to one explicitly selected message. The owner must choose the preset, channel and message and confirm before the dashboard applies reactions. Automatic reactions to incoming messages remain disabled; no unsolicited message reaction policy was invented.
- Added a live action preview that validates the action payload and reads the current allowlisted channel, target message where required, bot ownership where relevant, and effective permissions. It creates no proposal and executes nothing. Approval/execution still rechecks state.
- Added Memory Workspace copy, revision comparison, exact-ID opening, scope shortcuts and selective export controls. Copies remain separate records in the same privacy scope and retain source provenance. Exports require 1–100 explicitly entered IDs and do not delete or move records.
- Added tests for Memory copy/comparison, dashboard convenience controls and live Discord previews. These tests are included in the final suite; the complete 266-test suite now passes.
- The full original 80-item list has now been restored above and in the Notion project record. Many items remain incomplete; the reconciliation notes identify the major outstanding areas without marking similar existing foundations as complete by assumption.


### Slice 5 — persistent Memory, identity, workflow, server intelligence and Android capabilities

- Extended the existing SQLite-backed Memory Workspace with owner-scoped bookmarks, pins, custom categories, aliases, annotations, descriptive access labels, expiry/reminder timestamps, source references and named collections. Collections enforce the record's existing privacy scope; access labels never widen permissions. Expiry is a marker, not automatic deletion, and reminders are stored but not dispatched by a scheduler.
- Added persistent identity preferences with additive migration from the previous version-2 identity settings: display name, pronunciation dictionary, preferred vocabulary, response length, language, timezone, date format and interaction preferences. Changes to global mode, server profiles and preferences are recorded in a bounded history. Per-server name/language/timezone/response-length overrides are supported.
- Added durable task ownership and handover history. Tasks default to Aster; reassignment requires the configured owner, an explicitly confirmed change and a configured authorised target. Legacy task journals receive independent safe defaults without a schema reset.
- Added a persistent capability workspace for calendar events/countdowns, quiet-hours schedules, custom event definitions/conditions/cooldowns/priorities, one-time scheduled-action drafts, member notes, server event bookmarks, resource indexes, role assignment templates, welcome-message drafts, configuration snapshots, activity summaries, free-provider capability metadata and tool-result references.
- Quiet hours suppress ordinary Aster notification delivery; critical-severity events bypass quiet-hours suppression, while normal notification preferences still apply. Enabled custom event rules are evaluated against incoming human messages in allowlisted servers; matches create an owner-visible diagnostic event. Rule action descriptions are not executed.
- Scheduled actions remain drafts; approval changes their state to approved-pending-integration but does not execute them. Role presets and welcome profiles are templates only. Configuration snapshots are read-only and non-restorable. Activity summaries deduplicate captured message revisions and explicitly report incomplete coverage.
- Added owner-only APIs and OpenAPI descriptions for Memory metadata/collections, identity preferences/history, task ownership/handover, calendar, quiet hours, event rules, scheduled-action drafts, member notes/activity, resources, event/message bookmarks, quotes, role/welcome templates, configuration snapshots, provider profiles and tool-result references.
- Added explicit opt-in saving of bounded, metadata-only tool-result references. No full tool result payload is copied into the reference store; credential-like strings are redacted.
- Added Android Companion clipboard read/status-copy controls, Android Storage Access Framework file selection and metadata inspection, explicit one-level folder indexing capped at 200 entries, share-sheet intake for text/files, and network transport reporting alongside battery state. These operations are user-initiated; file contents are not scanned or uploaded.
- Added regression tests for Memory metadata and collections, identity preference migration/history, task ownership/handover, quiet-hour suppression, capability workspace persistence, event rules, scheduled-action draft boundaries, server templates/snapshots and message bookmarks. The full Node suite now passes: 266 tests, 0 failures.

### Remaining boundaries — not silently marked complete

- Message pin/unpin and forwarding are not yet wired as approved Discord action types. Message quote previews and message reference bookmarks are available.
- Channel topic and slowmode mutations remain deferred; read-only channel information and permission previews are available.
- Scheduled-action drafts do not have a background execution worker or automatic proposal handoff. Welcome profiles and role presets are inert templates pending a separately approved action flow.
- Android folder indexing is one-level metadata-only, capped at 200 items. It does not recursively scan, read or upload file contents.
- Activity summaries use only the bounded message history Aster has captured; they are not complete live server analytics.
- Provider profiles are metadata-only and explicitly free-labelled. No AI provider is connected or called in 1.2.11.
- The original 80-item programme is fully restored above. The 1.2.11 implementation now covers the persistent pre-AI foundations listed in the slices, while the specific write/automation boundaries above remain intentionally unimplemented rather than being represented as working features.


## Final validation — 2026-12-10

- **Node suite:** 266 tests passed, 0 failures.
- **JavaScript syntax:** passed.
- **Production dependency audit:** 0 vulnerabilities.
- **Repository secret scan:** no leaks detected.
- **Android Companion:** debug APK and signed release APK builds passed; artifacts uploaded by GitHub Actions.
- **Windows Companion:** cross-platform syntax, Node tests, PowerShell syntax, desktop build and portable x64 package all passed; artifact uploaded.
- **Latest observed branch head:** `70f747b44ee0110fe284c3a4230f081c00c5c795`. The final user-authored terminal-result cleanup commit is included.
- PR #37 remains open, draft, mergeable and unmerged. Do not merge without explicit owner approval.
