# Aster

Aster is a private, local-first Discord bot and control centre for Android and Windows. It brings Discord server tools, a local dashboard, an authenticated REST API, an MCP interface and native Companion apps together in one self-hosted project.

Source release: **1.3.6.0** · Node package **1.3.6.0** · Android Companion **1.3.6.0** (version code **78**) · Windows Companion **1.3.6.0**

Current source release: **1.3.6.0** · Node package **1.3.6.0**

Requires Node.js **22.13 or newer** for the built-in SQLite engine.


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

## Model profile

Aster uses **Architect 1** only: four free OpenRouter roles with deterministic task routing. Use the Termux Widget shortcut **Model** to inspect the active models. There is no paid profile or profile-switch command.

## Approval and moderation controls

The Android Companion renders pending approvals and task checkpoints inline on Home. The Work tab combines the full task list and owner approval queue, with exact previews and per-request approve/reject controls. Successful button presses no longer spawn grey Toast boxes: controls use a subtle Aster-coloured ripple, and errors use a themed dialog.

Aster's owner-approved moderation catalogue now covers:
- Kick, ban, unban, timeout and clear timeout.
- Delete an exact selected set of up to 100 messages (Discord may skip messages older than 14 days).
- Change or clear a member nickname; add/remove a member role.
- Mute/unmute, deafen/undeafen, move and disconnect voice members.
- Create, edit and delete channels; create, edit and delete roles.
- Set and remove member/role permission overwrites.
- Update supported server moderation settings, including verification level, explicit-content filtering, notification defaults and AFK/system/rules/community channels.
- Create, edit, enable/disable and delete message-send AutoMod rules (keyword, spam, keyword-preset and mention-spam triggers; block, alert and timeout actions).
- Archive/unarchive, lock/unlock and delete threads.
- Prune inactive members using a 1–30 day threshold and optional role filters.

Every high-impact action creates a single-use owner approval in Companion, with extra confirmation for destructive actions and pruning. Aster rechecks the server allowlist, live Discord permissions and role hierarchy at execution time. Routine timeouts remain capped at five minutes. Discord does not let bots create or delete servers, bulk member listing requires the privileged Server Members Intent, and Discord API permissions still determine which actions Aster can perform.

## 1.3.3.12 autonomy and interface parity

Passive autonomy is event-driven rather than a fixed five-minute follow-up loop. Aster batches incoming events, explicitly decides whether there is a worthwhile action, and selects its next decision interval between 3 and 30 minutes. No-action is a normal outcome; malformed or non-structured decisions fail closed and do not create a Companion message. The Companion Activity page now exposes both runtime and maintenance logs, matching the browser dashboard's two-log view.

Free-model inference is limited locally to 20 requests per rolling minute and 50 per UTC day. Authenticated Companion API clients retain their separate 500-request rolling-minute and 100,000-request daily allowance. These are local ceilings only: upstream OpenRouter and Discord quotas remain independent.

## What Aster does

- **Discord bot:** connects to Discord, provides slash commands and works only within explicitly allowlisted servers and authorised owner accounts.
- **Server explorer:** browse captured messages and channel information, inspect members and roles where permissions allow, and work with threads, forums, reactions, emojis, stickers and rich message composition.
- **Local control centre:** responsive browser dashboard for status, Discord exploration, access controls, activity, Memory, notifications and system operations.
- **Android Companion:** native eight-tab app (Home, Chat, Activity, Tools, Devices, Work, Code and Settings) with Termux controls, widgets, Quick Settings integration, notification support, diagnostics, shortcuts and theme customisation. The optional floating overlay has been removed.
- **Companion chat recovery:** preserve the selected tab and scroll position across rotation, avoid rebuilding chat on resume, and retain a local cache of the last 30 messages across the five most recently opened conversations while the server archive is unavailable.
- **Windows Companion:** native eight-tab desktop app (Home, Chat, Activity, Tools, Devices, Work, Code and Settings) with service controls, update, backup, diagnostics, logs, approvals, tray support, file/folder selection, clipboard and terminal tools, theme/display settings, keyboard shortcuts and direct dashboard/Memory entry points.
- **Memory:** local SQLite-backed records, search, revisions, event/message history, integrity checks and owner-controlled maintenance.
- **Automation interfaces:** loopback-only REST API with a persistent SQLite request budget and MCP stdio server. Routine Discord messages, reactions, threads and own-message actions execute after live permission checks; bans, extended timeouts and structural changes require owner approval.
- **Architect 1 model routing:** Flash, Specialist, Companion and Fallback roles share one protected Aster identity and deterministic task routing. Each ordinary message is sent directly to its selected role; automatic coordinator, parallel-helper and independent-review calls are disabled. 1.3.3.0 introduced all four free model roles and the full local MCP catalogue with four-model failover, owner-approved high-impact actions, persistent Hide/Show context controls, a native Tasks and Approvals centre, and live access-control editing. Android Chat now preserves drafts, retains up to 1,000 messages per conversation, offers searchable history, and refuses sends when the model runtime is unavailable instead of inserting provider errors into the transcript. The chat archive retains up to 1,000 messages per conversation. The current local model-request cap is 50/day and 20 per rolling minute; OpenRouter's account-side quota applies independently and may be lower. Live calls require your own API key and both `AI_EXTERNAL_PROCESSING_ENABLED=true` (explicit consent to send chat context to OpenRouter) and `AI_ENABLED=true`. Companion Chat now explains which prerequisite is missing and offers an owner-only OpenRouter key test. Version 1.3.3.8 added fresh MCP tool discovery for every message and injects the complete tool catalogue and schemas into the system instructions. The full owner-scoped Memory Workspace is now connected, including protected Core instructions, record search, history and duplicate detection, SQLite Reader, organisation metadata, Historian, integrity checks, explicit non-destructive optimization and direct owner-authorized create/edit/archive/restore for ordinary Memory, with protected Core instructions remaining read-only. Core instructions remain present even under Hide All; Memory data visibility remains separately controllable. Companion also reports and stores provider-returned model identity. Earlier releases experimented with an on-demand Fallback coordinator and parallel helpers; these automatic extra inference calls have been removed in 1.3.4.1. Version 1.3.3.11 adds fsync-backed conversation saves, a verified backup and restore path, no silent oldest-session eviction, pre-delivery response journaling, query-based retrieval from earlier Companion chats, a 50-message working conversation window, crash-loop protection with exponential backoff, and a free-model request ceiling configurable up to 500 per rolling 60-second window and 10,000 per UTC day. See [the 1.3.3.11 release notes](docs/ASTER-1.3.3.11.md).

Aster is designed to run locally. The bot, dashboard, API, Memory database and credentials remain on the device or computer where Aster is installed. It does not require a paid AI service or cloud-hosted control plane.

**Companion notifications:** Connect alerts use authenticated polling through `/api/companion/events` and `/api/companion/health` on the local dashboard service. Android Notification Access is optional and applies to the separate notification-listener integration; it is not required for Discord alert polling.

## Download

### Windows

**[Download Aster for Windows](https://github.com/LordAzrath/Aster-Discord/releases/latest)**

Install from PowerShell:

~~~powershell
irm https://raw.githubusercontent.com/LordAzrath/Aster-Discord/main/scripts/install-windows.ps1 | iex
~~~

Open a new terminal after installation, then run:

~~~powershell
Aster.cmd setup
~~~

The installer adds the command to the current user's PATH and creates Start Menu and desktop shortcuts. Launch **Aster Companion** from either shortcut.

### Android

Aster runs in Termux and uses the Android Companion app for its native interface.

1. Install [Termux](https://termux.dev/) and [Termux:API](https://github.com/termux/termux-api) from compatible sources.
2. In Termux, install Git and Node.js 22.13 or newer.
3. Clone and initialise Aster:

~~~bash
pkg update
pkg install git nodejs-lts
git clone https://github.com/LordAzrath/Aster-Discord.git ~/Aster
cd ~/Aster
npm install
cp .env.example .env
nano .env
npm run deploy:commands
~~~

4. Enter your Discord application ID and bot token in the local .env file. Keep it private.
5. Install the Companion APK from the latest [GitHub Actions Android build](https://github.com/LordAzrath/Aster-Discord/actions/workflows/android-floating.yml) or the release assets when available. Grant only the Android permissions required for the features you use.
6. Install the Termux command and widget shortcuts (the installer creates globally usable `Aster` prefix commands and self-locating `Aster ...` widgets):

~~~bash
bash scripts/install-termux-shortcuts.sh
source ~/.bashrc
~~~

For an existing Termux installation, use the Update command/script for source updates and Update App when the Android Companion source has changed.

### Source installation

Requirements: Git and Node.js **22.13+**. From a checkout:

~~~bash
npm install
cp .env.example .env
npm run deploy:commands
npm start
~~~

Configure the required Discord application and bot credentials in .env before starting. Do not commit .env, database files, logs, backups or API credentials.

## Everyday use

### Termux commands

Install or refresh the command registry:

~~~bash
cd ~/Aster
bash scripts/install-termux-shortcuts.sh
~~~

The registry exposes standalone commands and equivalent Aster-prefixed forms. Common actions include:

| Command | Purpose |
|---|---|
| Open | Enter the Aster project directory |
| Update | Update the source and required dependencies |
| Update App | Update the Android Companion APK |
| Run | Start Aster using the installed dependencies |
| Start / Stop / Restart | Manage the bot process |
| Status | Show process and service status |
| Logs | Inspect runtime logs |
| Dashboard | Open the local dashboard |
| Check / Diagnose | Run maintenance and health checks |
| Backup | Create a local backup |
| Shortcuts | Refresh Termux:Widget shortcuts |

The same actions are available through Aster-prefixed Termux:Widget entries (for example, **Aster Update** and **Aster Status**). Windows installs the shared command aliases as `.cmd` shims and creates matching Start Menu command shortcuts. The global shell prefix `Aster <command>` works from any directory; invoking `Aster` by itself changes the interactive shell into `~/Aster`. `AsterUpdate`, `AsterRun`, `AsterStatus` and other `Aster...` helpers are also available. Prefix commands run inside the Aster checkout without changing the caller's directory. Run does not install dependencies; use Update for updates.

### Windows commands

After installation, use `Aster Update`, `Aster Update App`, `Aster Run`, `Aster Start`, `Aster Stop`, `Aster Restart`, `Aster Status`, `Aster Logs`, `Aster Dashboard`, `Aster Diagnose`, `Aster Check`, `Aster Backup` and `Aster Shortcuts` from Command Prompt or PowerShell. The installer also creates standalone and `Aster`-prefixed `.cmd` aliases from the shared command registry. `Run` only starts the already-installed runtime; it never installs dependencies. `Update` updates the source and dependencies, runs tests, and restarts Aster if it was running. `Update App` updates the Windows Companion package and preserves `.env`, `data`, `logs` and `Memory`.

The Windows Companion provides the same eight-tab navigation as Android, including Work and Code. Keyboard shortcuts: Ctrl+1 Dashboard, Ctrl+2 Memory Workspace, Ctrl+3 Status, Ctrl+4 Logs, Ctrl+5 pending approvals, Ctrl+6 Work and Ctrl+7 Code. See the [Windows guide](docs/WINDOWS.md) for details.

## Dashboard and local services

When Aster is running, open:

- Dashboard: http://127.0.0.1:8787
- Local REST API: http://127.0.0.1:8788
- API documentation: http://127.0.0.1:8788/docs (when enabled by the running build)

Services bind to loopback by default. Do not expose the local API or dashboard directly to the public internet.

## Security and privacy

- Store the Discord bot token only in the local .env file. Never paste it into chats, screenshots, issue reports or source control.
- Use Discord's allowlists and owner authorisation to restrict server and administrative access.
- The dashboard and API are intended for local use and bind to 127.0.0.1.
- Ordinary owner-authorized Memory records can be created, edited, archived (recoverable delete) and restored directly through the authenticated internal MCP Memory tool. These operations do not require a consent prompt; protected Core identity, security and operating instructions remain read-only. Optional review proposals remain available when explicitly requested.
- Discord writes are checked against current server allowlists, target permissions and Discord permissions. Routine permitted messaging/reaction/thread actions execute directly; high-impact moderation, extended timeouts, structural changes and access-control changes retain owner-approval requirements.
- Windows setup protects local credentials using account-scoped file permissions and DPAPI where applicable.
- Backups may contain secrets, API credentials and Memory data. Store them securely.
- Review requested Android permissions and keep Termux/Companion components updated.

## Platform differences

Android-specific features include Termux command execution, Termux:Widget, Quick Settings integration, Shizuku support and Android notification channels. Windows provides native process management, tray notifications, filesystem/clipboard tools and Windows shortcuts instead. Shared Discord, dashboard, REST, MCP and Memory capabilities are designed to behave consistently across both platforms.

## Documentation

- [Windows installation and usage](docs/WINDOWS.md)
- [Project documentation](docs/)
- [Security and public-repository readiness](docs/)

## Support and contributions

Report reproducible bugs and request features through [GitHub Issues](https://github.com/LordAzrath/Aster-Discord/issues). Include the platform, Aster version, relevant redacted logs and steps to reproduce. Never include tokens, credentials, private message contents or unredacted backups.

Aster is an independently maintained project. Features that depend on platform permissions, Discord permissions or optional integrations may require additional setup and may not be available on every device.
