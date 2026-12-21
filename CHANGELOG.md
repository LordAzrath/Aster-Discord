# Aster release history

## 1.3.6.5 — agent chat, authority hardening and release trust

See the [1.3.6.5 release notes](docs/ASTER-1.3.6.5.md) and [Muse bridge guide](docs/MUSE-BRIDGE.md).

- Muse bridge grows to 60 tools: `aster_agent_chat` (talk to Aster's own AI, session continuity, guild-locked, audited, rate-bounded) and `aster_list_automod_rules`. Secret-free pairing/auth diagnostics in bridge status, `Muse Status`/`Test` and dashboard; new `Muse Serve [On|Status|Off]` command (44 registry commands) for the tailnet-only Serve route. Existing pairing credentials keep working.
- Authority/privacy: scope split by authority class (generic `propose` = routine writes only), no self-approval/self-generated confirmations, owner Memory withheld from non-owner context, non-owner tool allowlist with server-side channel-to-guild confinement, AI sub-quotas with owner reserve, panic stop, archiving retention/opt-out/erasure, permission presets + Administrator warning, Windows Companion scope/setup fixes.
- Release trust: single immutable publisher with checksums/SBOM/provenance, read-only unsigned PR workflows, SHA-pinned Actions + Dependabot, `npm ci` everywhere, verified Windows/Android install/update paths, version-consistency check in `npm run check`, dashboard URL allowlist, structured secret redaction.
- Android version code is 83. Behaviour changes and deferred items are listed in the release notes.

## 1.3.6.4 — Muse integration and unified AI access

See the [1.3.6.4 release notes](docs/ASTER-1.3.6.4.md) and [Muse bridge guide](docs/MUSE-BRIDGE.md).

- Added a separate loopback Streamable HTTP MCP gateway for Muse on `127.0.0.1:8790` (REST API on 8788 is never exposed), disabled by default, with exact Host/Origin allowlists, persistent rate limiting, bounded requests and an activity journal.
- Pairing uses regenerating one-time codes (5-minute expiry, attempt cap, hashed at rest) bound to a single Discord server, with server-side guild lock on every tool call, pause-writes/pause-all kill switch, immediate revoke, write audit and idempotency dedupe. No long-lived token is shown in setup.
- Full normal-AI parity: all 50 stdio MCP tools plus deliveries, tasks, identity, visibility, agent status, action preview, full registry execute and bridge status (58 tools), including Memory/Historian and Code workspace access in the same fashion as the other AIs. `aster_execute_read_tool` now genuinely rejects non-read tools.
- Added the shared Aster Muse command family (`Setup`, `On`, `Off`, `Pair`, `Pause`, `Resume`, `Status`, `Test`, `Revoke`) with matching Android/Windows Companion controls, Termux Widget shortcuts and a dashboard Muse bridge panel.
- Committed `package-lock.json`, placeholdered real-looking IDs in `.env.example`, and aligned Node, Android and Windows release metadata at 1.3.6.4; Android version code is 82.
- Preserved the Flash, Specialist, Companion and Fallback architecture, existing provider configuration, and the hard blocks on code execution, shell access and wider-phone access.
- Live Muse pairing on the owner's device remains a manual acceptance step; no live Discord verification is claimed by automated tests.

## 1.3.6.3 — Termux updater confirmation fix

- Normalize terminal replies before interpreting the Y/N confirmation, including carriage returns and surrounding whitespace, so an affirmative response is not mistaken for cancellation.
- Give each pre-update backup archive a unique process-specific filename.
- Keep local untracked files protected while applying the update.


## 1.3.6.2 — social awareness, server inspection and personality

See the [1.3.6.2 release notes](docs/ASTER-1.3.6.2.md).

- Added optional presence/activity awareness and transient typing indicators, with bounded in-memory retention and no message-content capture.
- Added read-only MCP tools for allowlisted server presence snapshots, invite metadata and webhook metadata.
- Added owner-approved channel and role ordering with hierarchy checks.
- Strengthened Aster's consistent personality across Discord and Companion Chat; added the owner-selectable personable mode.
- Added focused social-awareness and MCP integration tests.
- Synchronized Node, Android and Windows to 1.3.6.2; Android version code is 80.


Historical release summaries are kept here so the repository front page stays focused on installation, capabilities and current usage.

## 1.3.6.1 — synchronisation and MCP performance

See the [1.3.6.1 release notes](docs/ASTER-1.3.6.1.md).

- Ordinary conversation no longer starts or waits for MCP; background health checks inspect the client without waking it.
- Live tool requests reuse a ten-minute catalogue cache, share concurrent refreshes and send a relevance-ranked subset of tool schemas.
- Node, Android and Windows versions are aligned at 1.3.6.1; Android version code is 79.
- The coordinated release workflow builds and publishes the signed Android APK and Windows x64 package together.

## 1.3.6.0 autonomous execution and Chat navigation

See the [1.3.6.0 release notes](docs/ASTER-1.3.6.0.md).

- Chat on Android and Windows now shows a **↓ Latest** control only when the transcript is scrolled away from the newest message. Selecting it returns to the bottom; normal polling continues to preserve the reader's position when they are browsing older messages.
- Passive autonomy can use the available tool catalogue to perform routine actions that pass Aster's live allowlist and permission checks, rather than being limited to a Companion-only message decision. It reports the result in Companion and raises a notification when owner approval is required.
- Autonomous task steps now retain the exact approval IDs returned by tool execution. Approving the linked request automatically resumes the waiting task; multiple linked approvals must all be resolved first.
- Passive Companion updates are recorded as delivered when committed to the local conversation store, avoiding stale pending delivery labels while the Companion is closed.
- High-impact actions, Code mutations/execution, external-processing consent, provider configuration and resource limits remain protected by their existing controls. Aster does not gain arbitrary shell or unrestricted filesystem access.

## 1.3.5.0 Windows Companion parity

See the [1.3.5.0 release notes](docs/ASTER-1.3.5.0.md).

- Expanded the Windows Companion to the same eight-tab structure as Android: Home, Chat, Activity, Tools, Devices, Work, Code and Settings.
- Added native Windows multi-session Chat with saved history, new/rename/fork/delete controls, per-session drafts, Stop and live activity summaries; Work task listing, creation and resume controls; and a dedicated Code workspace for listing, viewing, creating, editing, deleting and requesting execution of files. All Code mutations and runs remain proposals that require owner approval.
- Android and Windows Chat now share cancellable provider requests, MCP activity summaries and confirmed conversation deletion. Android retains the selected Companion tab across orientation changes.
- Added the Windows delivery outbox status view, shared approval inbox, matching visual themes and brightness modes, density and default-tab settings, and keyboard navigation for Work and Code.
- Windows command dispatch now reads the same `aster-command-map.json` registry as Android, including multiword commands and aliases such as `Aster Update App`. `Run` remains a start-only operation and never installs dependencies; `Update` performs source/dependency updates and checks; `Update App` refreshes the Windows Companion package while preserving local data.
- The Windows installer now installs command shims, Start Menu command shortcuts, desktop/Start Menu app shortcuts and the user PATH entry without administrator access. Windows-specific integrations use native equivalents; Android-only Termux, Shizuku, Quick Settings and notification-channel controls remain platform-specific.

## 1.3.4.4 remote Python execution for Android

- Added an opt-in Piston-compatible remote Python backend for Android/Termux, where stock Android kernels commonly prevent the Linux user/mount namespaces required by Bubblewrap.
- Local Linux hosts continue to use the existing Bubblewrap + prlimit sandbox. Remote mode is never selected automatically and never silently falls back from local isolation.
- Remote execution requires an explicit endpoint and a separate consent switch. The exact approved Code workspace snapshot is uploaded to that endpoint; the owner approval preview names the remote host and warns about the upload. API credentials remain in the local Termux environment.
- Remote runs retain bounded workspace/file sizes, bounded run time and memory requests, output caps, immutable approval hashes and separate owner approval for every generated output file. Scripts should write generated files into `output/` or the path in `ASTER_OUTPUT_DIR`.
- Aster labels remote execution as provider-managed and does not claim to independently verify the endpoint's container, network or resource-isolation policy. Use only a runner whose operator and security policy you trust. No hosted execution provider or API key is bundled.
- Android and Windows Companion version metadata is aligned at 1.3.4.4; Android version code is 76.

Configure the optional backend in `.env` with `ASTER_PYTHON_SANDBOX_MODE=remote-piston`, `ASTER_PYTHON_REMOTE_URL`, and `ASTER_PYTHON_REMOTE_CONSENT=true` only after reviewing the provider's data handling. An API key may be set with `ASTER_PYTHON_REMOTE_API_KEY`. See [the 1.3.4.4 release notes](docs/ASTER-1.3.4.4.md).

## 1.3.4.3 Python sandbox, Discord delivery and Historian reconciliation

- Added a Python runner that is enabled only when Aster verifies Linux bubblewrap network isolation and prlimit resource controls. Python executes from the approved immutable workspace snapshot, with no host home mount, read-only runtime/workspace mounts, a 4 MiB temporary /tmp and an 8 MiB temporary /output, no network access, bounded memory/CPU/processes/file size/descriptors and a hard timeout. Successful UTF-8 files written to /output (up to 10 files, 256 KiB each and 512 KiB total) become separate owner-approved Code file proposals; scripts never write directly into the real workspace. If the sandbox probe fails (including Android kernels that block user namespaces), Python execution stays disabled; source files remain editable.
- Added owner-approved Discord file attachments directly from Code workspace files. Current Code workspace files are capped at 256 KiB each; Discord's transport ceiling is 8 MiB. The selected file's hash is checked again at send time so edits after approval invalidate the proposal.
- Added the Discord Delivery Outbox to Work. Aster can propose immediate messages, scheduled messages (up to 30 days ahead), one-shot conversation openers and openers armed for the next Aster restart. Every send waits for owner approval; the owner can approve for the scheduled time, explicitly send now, release an already-approved delivery with a later go signal, cancel or reschedule approved pending deliveries, and manually resolve uncertain outcomes after checking Discord.
- One-shot openers post only once, then wait for a human reply or close after the reply window. They do not create a phantom follow-up queue or send another message without a new owner-approved action.
- Added durable delivery receipts with Discord message ID/URL, actual send time and schedule delay. Delivery proposals accept idempotency keys. If Aster restarts or loses the connection while a send outcome is ambiguous, the item becomes delivery-unknown and is never automatically retried, avoiding accidental duplicate posts.
- Added merged Historian reconciliation: the memory/timeline endpoint with includeLive=true combines archived captures with the latest 100 messages fetched from the selected Discord channel, deduplicates by message ID and sorts chronologically. Live search can combine the archive with the same bounded recent channel history.
- Added JSON, CSV and Markdown history export, plus explicit Gateway interruption intervals. Clean stop/reconnect windows are recorded; unclean restarts are marked with an unknown offline boundary. Aster reports possible gaps instead of inventing messages or claiming a complete history.
- Added AI tools discord.delivery.propose, discord.delivery.status, discord.delivery.release, discord.messages.search_live, memory.timeline.reconcile and memory.export. Delivery proposals remain owner-approved; live search is read-only and requires an allowlisted server plus View Channel and Read Message History permissions.
- Updated Android Companion Work with the delivery outbox and Code with conditional Python run support and owner-approved Python output-file imports. Version metadata is aligned at 1.3.4.3; Android version code is 75.

Scheduled times are targets, not a guarantee that Discord will accept a message at the exact millisecond. Aster records the actual delivery delay and Discord's returned message receipt. Discord rate limits, process downtime and connectivity can delay a send; an uncertain send is surfaced rather than silently repeated.

## 1.3.4.2 Code workspace and Companion API

- Added a dedicated persistent Code workspace for AI-drafted JSON, text, JavaScript, Python and other supported files. File creation, editing, deletion and execution are queued for explicit owner approval in the combined Work centre.
- Added bounded workspace file APIs and AI tools (`aster_code_files`, `aster_code_propose`). Existing Companion credentials gain the required proposal scope automatically without rotating tokens. File access is confined to the Code directory; names and extensions are validated, symlinks are rejected, and file sizes are capped.
- JavaScript runs from an immutable read-only snapshot (2 MiB total workspace cap) and is fail-closed unless Node.js 25+ can enforce filesystem, network, environment and process restrictions. Python files can be stored and edited; Python execution is added in 1.3.4.3 only on hosts where the OS-level bubblewrap/prlimit sandbox passes its isolation probe. Node's permission model is a safety boundary, not a guarantee against malicious code; inspect the exact file before approving execution.
- Combined Tasks and Approvals into one Work tab and added a separate Code tab in Android Companion.
- Raised the authenticated Companion API client's local daily request ceiling from 10,000 to 100,000 per UTC day.
- Kept the rolling-minute ceiling at 500 requests per client. This is an API allowance only; it does not increase OpenRouter model-inference quotas or Discord rate limits.

## 1.3.4.1 model routing and rate-limit reduction

- Architect 1 is now the only available model profile. Paid Architect 2, paid budget settings and profile switching have been removed.
- Removed the automatic coordinator call that previously ran before every primary response, along with automatic parallel helper and independent-review calls. Ordinary messages now go directly to one deterministically selected Architect 1 role.
- Kept Architect 1's four free roles (Flash, Specialist, Companion and Fallback) and their existing task routing. Sequential free-model failover remains available for non-rate-limit failures; HTTP 429 stops further model attempts.
- The local AI request ledger is now capped at **20 requests per rolling minute** and **50 per UTC day**, matching the conservative free-tier allowance configured for this profile. OpenRouter can still impose lower or model-specific limits.
- Existing saved Architect 2 profile selections are automatically normalised to Architect 1. Existing API keys, conversation history and Memory are untouched.

## 1.3.3.14 reliability and autonomy repairs

This release closes several integration gaps found in the full source audit:

- Android Chat continuously refreshes the open conversation, so unsolicited Aster messages appear without leaving and reopening the chat. Transcript fetches acknowledge pending assistant messages; messages are no longer marked delivered merely because they were saved.
- Autonomous Companion decisions receive recent context from multiple existing conversations and can select the conversation that best fits the follow-up, rather than always targeting the newest session.
- Agent Tasks now have a background executor. It processes queued steps in order, checkpoints completed work, preserves interrupted work for review after restart, and uses the normal Aster tool permissions and approval rules. The Android Work tab can create and manage tasks alongside owner approvals.
- Task collection creation is correctly owner-authenticated. Paused work no longer counts as active execution or blocks passive activity indefinitely, and an approved pause can be resumed when no uncertain step exists.
- OpenRouter HTTP 429 responses stop model cycling and trigger a temporary backoff. Aster now limits free-model inference to 50 requests/day and 20/minute; upstream provider limits remain separate and may be lower.
- Added regression coverage for task execution, task creation permissions, transcript delivery acknowledgement, and autonomous conversation selection.

The Android Companion source metadata in 1.3.4.2 was version 1.3.4.2 (version code 74). Existing local data and credentials are retained. This release does not bypass OpenRouter account quotas or Discord approval requirements.

## 1.3.3.12 autonomy and interface parity

Passive autonomy is event-driven rather than a fixed five-minute follow-up loop. Aster batches incoming events, explicitly decides whether there is a worthwhile action, and selects its next decision interval between 3 and 30 minutes. No-action is a normal outcome; malformed or non-structured decisions fail closed and do not create a Companion message. The Companion Activity page now exposes both runtime and maintenance logs, matching the browser dashboard's two-log view.

Free-model inference is limited locally to 20 requests per rolling minute and 50 per UTC day. Authenticated Companion API clients retain their separate 500-request rolling-minute and 100,000-request daily allowance. These are local ceilings only: upstream OpenRouter and Discord quotas remain independent.
