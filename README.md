# Aster

Aster is an independent Discord bot and local control centre for Android and Windows. The same Node.js bot, REST API, MCP stdio server, dashboard and approval broker run on both platforms. Android uses Termux and Aster Companion; Windows includes Command Prompt and PowerShell commands plus a desktop Companion executable.

## Download Aster for Windows

**[Download the latest Windows Companion](https://github.com/LordAzrath/Aster-Discord/releases/latest)** · [Windows installation guide](docs/WINDOWS.md)

One-command install from PowerShell:

```powershell
irm https://raw.githubusercontent.com/LordAzrath/Aster-Discord/main/scripts/install-windows.ps1 | iex
```

After installation, open a new terminal and run `Aster.cmd setup`; launch **Aster Companion** from the Start Menu or desktop shortcut.

## Current status

- Discord Gateway bot with `/aster ping` and `/aster about`
- Local dashboard at `http://127.0.0.1:8787`
- Browse the latest 30 messages from readable channels in allowlisted servers
- Send messages and reply to selected Discord messages
- Manage authorised Discord user IDs and allowed servers from the local dashboard
- Android app named **Aster Companion App**, with six native tabs (Home, Chat, Activity, Tools, Devices and Settings), configurable Home cards and the full dashboard (floating overlay removed)
- Windows desktop **Aster.exe** Companion with Home, Chat, Activity, Tools, Devices and Settings tabs, persistent visual themes, density and default-tab settings, service controls, file/clipboard/terminal tools, and authenticated proposal review; Command Prompt and PowerShell command runners
- Provider-neutral agent runtime and Companion chat; live AI remains disabled and no paid model calls are made
- SQLite-backed local Memory with FTS5 search (when available), record revisions, event/message history, integrity checks and owner-only maintenance
- Coordinated release: **1.2.18** — Node package **1.2.18**, Android Companion **1.2.18** (version code **48**) and Windows Companion **1.2.18**. Windows has a native six-tab Companion, selectable themes and display modes, a one-command installer, Start Menu/desktop shortcuts, keyboard shortcuts, direct Dashboard and Memory Workspace entry points, and a first-class GitHub Release asset.
- Discord token remains in a platform-local `.env`; Windows setup restricts its ACL to the current account

## Aster 1.2.12 — Android Companion redesign

- Replaces the dashboard-first Android app with six persistent native tabs: Home, Chat, Activity, Tools, Devices and Settings. Windows Companion now provides direct access to the shared Dashboard and Memory Workspace, in addition to native controls, chat, tray and approvals.
- Home is a configurable control centre with persistent card visibility, ordering, per-card sizing, quick-action selection, display density and a configurable opening tab. Aster Status remains visible and distinguishes fresh process state from unknown/stale information.
- Chat has its own chatbot-style screen and explicitly reports that no AI provider is connected. It does not fabricate responses; AI provider integration remains in 1.3.x.
- Activity provides bounded local operation history, search, outcome/type filters and source metadata. It remains separate from security audit records.
- Tools organises commands, favourites, shortcuts, approvals, file/clipboard tools, notifications and existing dashboard utilities.
- Devices groups Termux, Android permissions, notification polling, widgets, Quick Settings, Shizuku and optional Termux:GUI. Settings exposes layout, density, credentials, notification channels and diagnostics.
- Termux command execution remains owner-initiated, allowlisted and result-aware. Existing bot databases, credentials and user configuration are preserved.

## Aster 1.2.9 — durable tasks and runtime thoughts

- Adds a durable task journal with bounded plans, checkpoints, idempotency protection and conservative recovery after restarts.
- Automatically saves every generated idle thought and successful AI task output under separate `Memory/Core/Thoughts` sections; the AI does not need to request saving. Aster can append new runtime entries but cannot revise or delete prior thought archives.
- Aster can create, revise, categorize and archive non-authoritative ideas under `Memory/Misc/Ideas`; archiving preserves the file.
- Each generated thought is saved immediately; 15-second checkpoints and graceful-shutdown saves provide additional recovery protection. Interrupted task steps are never replayed automatically.
- Core instructions remain protected. Thought archives and ideas are reference data, not instructions or permission to act; hidden model reasoning and raw conversation transcripts are not stored.
- Idle generation remains disabled until an owner explicitly enables an approved provider. No AI provider, model calls, paid services or unsolicited Discord messages are enabled.
- Aligns Android Companion at 1.2.9 (version code 42) and Windows Companion at 1.2.9. See [Aster 1.2.9 release notes](docs/ASTER-1.2.9.md).

## Aster 1.2.8 — Historian and Memory Intelligence

- Merges captured server events and message revisions into a bounded, time-ordered Historian timeline, with per-server capture coverage and explicit gap/permission limitations.
- Adds owner-only deterministic Memory suggestions: only explicit owner cues such as “Aster, remember that…” or “my preference: …” create pending proposals. Suggestions remain provenance-labelled reference material and require manual approval; nothing is silently promoted or deleted.
- Supports private-DM owner cues as owner-global proposals and allowlisted-server cues as server-scoped proposals. Non-owner messages, unallowlisted servers and credential-like content are excluded.
- Records thread membership changes where Discord supplies them. Existing message edits/deletions, role/member/channel events, snapshots and bounded startup backfill remain in place.
- Adds REST and local MCP read tools for Historian timeline, capture coverage and Memory Intelligence status.
- Aligns Android and Windows Companion metadata at 1.2.8; Android version code 41.
- Includes Gitleaks in repository CI with a full-history checkout. This is an additional automated check, not a guarantee that every secret or external copy is detected.
- This consolidated 1.2.8 update is based on the current `main`, which already contains the merged 1.2.7 maintenance, updater-preservation and Publicity work. Those commits are retained in history and are not cherry-picked a second time.
- No AI provider, model calls, paid services, cloud sync, automatic Memory promotion, or autonomous Discord administration. See [Aster 1.2.8 release notes](docs/ASTER-1.2.8.md).

## Aster 1.2.7 — stability and maintenance

- Expands syntax validation to discover every JavaScript file recursively across source, dashboard, scripts and tests, reducing the risk that newly added modules escape checks.
- Handles fatal unhandled promise rejections by performing an orderly shutdown and returning a failing process exit status rather than continuing in an unknown state.
- Makes shutdown cleanup resilient: dashboard, local API, Discord client and SQLite Memory are each closed independently, and shutdown no longer forces an immediate process exit that can truncate logs.
- Access-control JSON now fails closed when malformed or unreadable instead of silently falling back to environment allowlists.
- Clearing activity resets stale event deduplication and notification rate-limit state; update regression tests also cover locally deleted tracked files.
- Companion APK updates now inspect failed workflow job metadata and distinguish a GitHub runner-allocation failure (no runner and no steps) from an actual build-step failure. Failed builds never replace the last downloaded APK.
- Aligns package and Android Companion release metadata at 1.2.7; Companion version code is 40.
- No new AI provider, model calls, paid services, cloud sync, or autonomous Discord administration.

## Aster 1.1.2 — command, UI and graphics overhaul

- Aster-prefixed commands enter `~/Aster` before dispatch, regardless of the shell's starting directory.
- Dashboard navigation is grouped into Overview, Discord, Access and System workspaces.
- Responsive dashboard visual system refreshed with improved contrast, spacing, panel hierarchy and mobile navigation.
- Native Companion control drawer now has clearer command/tool group labels and refreshed surfaces.
- Updated adaptive launcher mark and app palette.
- Companion version: **1.1.2** (version code **26**).
- Existing local-only API, MCP stdio, Companion approval, backup and no-paid-AI boundaries are preserved.

## Install or update in Termux

Node.js **22.13 or newer** is required for the built-in SQLite Memory engine. Clone the repository into `~/Aster`, install dependencies, configure `.env`, and deploy the slash commands once:

```sh
cd ~
git clone https://github.com/LordAzrath/Aster-Discord.git Aster
cd ~/Aster
npm install
cp .env.example .env
nano .env
npm run deploy:commands
```

If you already have Aster, use the new **Run** command or shortcut after updating the repository once. Never paste the Discord token into chat or commit `.env`.

## Termux commands and shortcuts

Install or refresh the command registry:

```bash
cd ~/Aster
bash scripts/install-termux-shortcuts.sh
source ~/.bashrc
```

Aster uses one canonical command registry for standalone shell commands, `Aster <command>` forms and Termux:Widget shortcuts. Every registered command has at least three synonyms. Multiword commands also accept the listed alternate word orders; spaces, hyphens and underscores are interchangeable. Every synonym and word-order form can be prefixed with `Aster`, which enters `~/Aster` before dispatch. `Aster` by itself enters the project directory.

| Action | Canonical command | Examples of synonyms / orientations |
|---|---|---|
| Open project | `Open` | `Enter`, `Project`, `Root`, `Home`; `Open Project` / `Project Open` |
| Backup | `Backup` | `Save`, `Snapshot`, `Archive`, `Bkup`; `Back Up` / `Up Back` |
| Update code | `Update` | `Pull`, `Sync`, `Refresh`, `updatecode`; `Update Code` / `Code Update` |
| Update Companion APK | `Update App` | `App Update`, `Companion Update`, `APK Update` |
| Run | `Run` | `Launch`, `Execute`, `startbot`, `bringonline` |
| Start / stop / restart | `Start`, `Stop`, `Restart` | `Activate`, `PowerOn`, `On`; `Halt`, `Disable`, `Off`; `Reload`, `Cycle`, `Relaunch`, `Reboot` |
| Status / logs | `Status`, `Logs` | `State`, `Info`, `Report`; `Log`, `Output`, `viewlogs` |
| Dashboard | `Dashboard` | `Dash`, `Web`, `controlpanel`; `Open Dashboard` / `Dashboard Open` |
| Diagnose / health | `Diagnose`, `Health Checkup` | `Doctor`, `Diag`, `Troubleshoot`; `Health`, `System Health`, `Check Health` |
| Check / maintenance | `Check`, `Maintenance` | `Test`, `Tests`, `Verify`, `Validate`; `Maintain`, `Reliability`, `Stability`, `Security`, `Feature Freeze` |
| Public repository audit | `Publicity` | `Public Audit`, `Repository Audit`, `Public Readiness`, `Repo Audit` |
| Shortcuts | `Shortcuts` | `Widgets`, `Widget`, `refreshshortcuts`, `setupwidgets` |
| App / Companion / Boot setup | `App Setup`, `Companion Setup`, `Boot Setup` | `Setup App`, `Android Setup`; `Setup Companion`, `Termux Setup`; `Setup Boot`, `Startup Setup` |
| Notifications | `Notifications Test`, `Notifications Setup` | `Alert Test`, `Test Alerts`; `Alert Setup`, `Connect Alerts` |
| Memory | `Memory Status`, `Memory Verify`, `Memory Optimize`, `Memory Reindex`, `Memory Search`, `Record History`, `Memory Events`, `Memory Messages`, `Memory Snapshot` | `Status Memory`, `Verify Memory`, `Optimize Memory`, `Rebuild Memory`, `Search Memory`, `Record History`, `Event History`, `Message History`, `Server Snapshot` |
| Help | `Help` | `Commands`, `Usage`, `Guide`, `Manual` |

Examples (all equivalent):

```bash
Backup
Back Up
Aster Backup
Aster Back Up
Aster Save
Aster Create Backup

Update App
App Update
Aster Update App
Aster App Update

Health Checkup
Checkup Health
Aster Health Checkup
Aster Checkup Health

Memory Search dragon
Aster Search Memory dragon
```

The Widget deliberately shows one prefix-free shortcut per action, not every synonym. It includes **Backup** and a single **Update App** entry (never a duplicate **App Update** entry). Refresh the Termux:Widget home-screen widget after installing the shortcuts.

## Running Aster

The service manager is the recommended background runner:

```sh
bash scripts/aster-service.sh start
bash scripts/aster-service.sh status
bash scripts/aster-service.sh logs
bash scripts/aster-service.sh stop
```

Or run `Run` to start the already-installed version and display recent logs. Run `Update` first when you want to fetch new code, update dependencies and run checks. Do not run `npm start` alongside the service manager; that would create two bot processes.

Logs are stored at `~/Aster/logs/aster.log`. The process manager uses a Termux wake lock while Aster runs, which may increase battery use. Optional boot startup is available with `bash scripts/install-termux-boot.sh`; install and open Termux:Boot first.

## Android app

The Android Companion app is version 1.2.16 (version code 47). For permanent app updates, run `Aster App Setup` once and then `Aster App Update` whenever you want to build and install the newest version. Android will ask you to approve each installation.

The Android companion is named **Aster Companion App**. Opening the app no longer starts or restarts Aster automatically; use **Run** when you want to start the bot. The app opens to its native six-tab interface: Home, Chat, Activity, Tools, Devices and Settings. Home is configurable, Chat is a dedicated provider-not-connected interface until the 1.3.x AI integration, and the existing Discord dashboard remains available from Tools. The floating overlay was removed in 1.2.16; use the full browser dashboard instead.

One-time setup is required because Termux blocks external app command execution by default:

1. In Termux:

   ```sh
   mkdir -p ~/.termux
   touch ~/.termux/termux.properties
   grep -q '^allow-external-apps=true$' ~/.termux/termux.properties || echo 'allow-external-apps=true' >> ~/.termux/termux.properties
   termux-reload-settings
   ```

2. In Android Settings → Apps → Aster Companion App → Permissions → Additional permissions, grant **Run commands in Termux environment**.
3. No overlay permission is required. The floating overlay was removed in 1.2.16.
4. Aster must already be installed in `~/Aster` and have a valid local `.env`.

The RUN_COMMAND integration requires both the Android **Run commands in Termux environment** permission and `allow-external-apps=true` in Termux's `~/.termux/termux.properties`. Run `bash scripts/configure-termux-companion.sh` inside Termux to set the property and reload settings. The Companion now waits for Termux's result callback and displays the actual exit code/output instead of treating Android accepting an intent as proof the command ran. Termux 0.109 or newer is required for result callbacks.

The RUN_COMMAND permission is powerful: it allows Aster to execute commands inside Termux with Termux's access rights. Only grant it to this app if you trust the installed APK. The companion app does not contain the Discord bot token.

The Companion's Start/Stop/Restart, Status, Logs, Update, Check, Diagnose, Setup, Shortcuts and APK update controls use one result-aware Termux command bridge. The Terminal remains available for owner-entered commands. The Companion displays Termux stdout/stderr and exit status, rather than treating an accepted Android service start as proof of execution. The service manager reconciles stale PID files against live Node processes and waits for the actual Aster process to exit before reporting a successful stop.\n\nSee [Android companion instructions](android-floating/README.md). The signed APK is a personal install, not a Play Store release. The floating overlay service and its special overlay permission have been removed in 1.2.16.

## Dashboard and Companion features

- Live Gateway status, latency, uptime, joined servers and channel inventory
- Recent activity, allowlisted-server mentions/replies, and native Android alerts for DMs from configured authorised users
- Browse the latest 30 messages in channels where Aster has View Channel and Read Message History permissions
- Send messages and replies, add reactions, edit Aster-authored messages, and compose embeds with HTTPS images/GIFs and validated server stickers
- Create forum posts and public threads, browse active threads, reply in threads, and rename/archive/lock threads when permissions allow
- Server Explorer: server metadata, banner, roles, role permissions, category/channel inventory, effective bot permissions and readable channel permission overwrites
- Member lookup by Discord ID: username, display name, nickname, avatar/banner, dates, roles, and effective permissions where Discord exposes them
- Add/remove authorised user IDs and allow/block joined servers; changes are stored locally in `data/access-control.json`
- Export a privacy-safe diagnostics JSON report without message bodies, Discord IDs, or credentials
- Normal Android Companion app opens the six-tab native Companion interface. The existing Discord dashboard remains available from Tools; the full dashboard opens in the browser; no floating overlay is provided
- Mobile page-level scrolling avoids nested message/log scroll panes
- Native **Test alerts** checks the authenticated Companion polling path through the local dashboard API

All reads and writes remain constrained by the server allowlist and the bot's current Discord permissions. Aster cannot inspect hidden channels or press another bot's interactive buttons/select menus.

The dashboard binds only to loopback. It uses a random per-run bearer token, same-origin checks for write operations, request limits, and channel permission checks. Never expose the dashboard port to the public internet.

The first ID in `ALLOWED_USER_IDS` is the default owner unless `OWNER_USER_IDS` is set. Add `OWNER_USER_IDS` to `.env` if you want an explicit owner list. Owner IDs cannot be removed from the dashboard. Access-control changes are local to this Termux installation.

## Discord permissions

Aster uses the Gateway intents for Guilds, Guild Messages, Direct Messages and Message Content. Direct-message alerts are limited to configured authorised user IDs; Aster does not auto-reply. Direct Messages is not a privileged intent toggle. For browsing, Aster needs **View Channel** and **Read Message History** in the relevant channels. For sending, it needs **Send Messages**. Prefer these least-privilege permissions over Administrator.

## Checks

```sh
npm run check
npm test
```

GitHub Actions runs syntax checks and tests on pushes and pull requests. Signed Android release APKs are built on demand after one-time signing setup.

## Project boundaries

This is still a Discord agent shell, not an AI chatbot. It does not make model API calls, incur AI API charges, or automatically reply to messages. AI reasoning and persistent memory remain future work requiring an explicit provider and privacy/cost decision.


## Aster 1.1.10 — command registry and backup reliability

- Replaced scattered command cases with one canonical, data-driven command registry shared by standalone shell functions, `Aster`-prefixed commands and Widget actions.
- Every command has at least three synonyms; multiword commands accept explicit alternate word orders. All prefixed forms change into the Aster project before dispatch.
- Added exhaustive alias-resolution tests, including actual generated Bash functions and prefixed dispatch.
- Backup now performs a real shared-storage write probe, uses unique archive names, validates gzip and tar integrity, confirms Memory is included when present, and reports actionable storage failures.
- The Widget has one prefix-free shortcut per action; the Companion APK updater appears only once.
- AI provider, cloud sync, Discord permissions and Companion approval boundaries are unchanged.

## Termux command installation

After updating, run `Shortcuts` or `Aster Shortcuts`, then `source ~/.bashrc`. The installer regenerates the command functions and Widget shortcuts from `scripts/aster-command-map.json`. Use `Help` or `Aster Help` to see the complete alias and orientation list.

## Companion polling notifications

Aster queues notification events in a bounded in-memory queue and serves them through authenticated endpoints on its existing loopback-only dashboard at `127.0.0.1:8787`. Companion polls every five seconds while its user-enabled foreground service is active, posts Android notifications under the Aster Companion identity, and acknowledges delivered event IDs. The queue is memory-only: message bodies are not written to persistent storage by this delivery path.

One-time setup: grant Android notification permission, then tap **Connect alerts** in Companion. The app creates a random 256-bit bearer token, stores it in private preferences, and sends it to Termux through the existing RUN_COMMAND permission. Termux saves the token to `~/Aster/.aster-notify-token` with mode 600. No Android Notification Access permission or Shizuku setup is required for Aster alerts. The foreground service displays an ongoing **Aster alerts are active** notification while polling; use its **Stop alerts** action or the Companion control to pause it. If Aster is stopped, Companion retries with backoff and resumes when the local dashboard returns.

Use **Test alerts** to add a test event to the same queue used by real DMs, mentions and replies. Delivery is near-real-time while the foreground service and Aster are running; Android battery controls can still affect service availability. The previous notification-listener bridge remains only for the optional private inbox and is no longer part of Aster's alert-delivery path.


## Discord reactions and rich messages (0.9.6)

Aster now subscribes to Discord message reaction add/remove gateway events in allowlisted servers using the GuildMessageReactions intent and message/channel/reaction partials. Reaction events are added to the short in-memory activity feed. The dashboard message browser displays current reaction counts and lets the operator add a Unicode or custom emoji reaction (including by tapping an existing reaction).

The dashboard composer supports:
- Standard Unicode emoji and Discord custom emoji markup in message text.
- Rich embeds with title, description and HTTPS image/GIF URL.
- Image/GIF-only embed posts.
- Server stickers by sticker ID (up to three; the server's available sticker collection is checked before sending).
- Replies that include the same rich content.

The message browser now exposes message embeds, image previews, attachment links, sticker names and embedded component labels/status. Discord does not permit bots to click another user's or bot's interactive message-component buttons/select menus as though they were a human account. Aster can inspect and display the available component metadata and open normal HTTPS links, but cannot press those controls or bypass Discord's interaction ownership rules. The native Discord client remains the place to use those interactive components.

All message/reaction operations remain limited to allowlisted guilds and are subject to the bot's actual Discord permissions. The bot needs View Channel, Read Message History, Send Messages, Embed Links, Attach Files where applicable, Add Reactions, and Use External Emojis/stickers where the server requires them. No additional privileged intent toggle is required for GuildMessageReactions. Reactions on older uncached messages are fetched through partials.

### Companion notification troubleshooting

Aster 1.0.1 and later deliver bot alerts through the authenticated Companion polling API on the loopback-only dashboard at 127.0.0.1:8787. Companion polls /api/companion/events every five seconds while its user-enabled foreground service is active, then acknowledges delivered event IDs. The old 127.0.0.1:8789 notification-listener bridge is not part of Aster alert delivery; Notification Access is optional and only retained for the private inbox. If alerts stop, confirm Aster is running, open Companion and tap Connect alerts, allow Android notifications, and check that the ongoing “Aster alerts are active” notification is present. Then run `bash scripts/aster-health.sh` from the Aster directory. A health result of “authenticated, but no recent poll” means the Companion service has not polled recently; a token rejection means reconnect alerts. Do not disable Termux notifications globally because Termux may still need to show command/service status.


## Server, member, forum and thread tools (0.9.6 final)

The 0.9.6 dashboard also includes a server and permission explorer, member lookup, and forum/thread controls:

- Server inspection: server ID, name, description (when Discord exposes one), icon/banner metadata, owner, member count, verification/boost information, roles, role permission bitfields, channel inventory, channel permission overwrites, and the bot's effective server permissions.
- Channel inventory includes accessible channel types, including text, announcement, forum, voice, stage, category and other visible channel objects. Actual actions remain permission-checked.
- Member lookup by server + Discord user ID: username/tag, global display name, server nickname, user ID, profile/server avatar, account creation date, server join date, roles, effective permissions, bot status, boost status and available flags.
- Forum post creation with title and starter message; public thread creation in text/announcement channels; active-thread discovery; browse/reply in threads; rename, archive/unarchive and lock/unlock when Manage Threads is granted.
- Aster can edit only messages authored by Aster. It cannot edit other members' messages.

Discord's ordinary bot API does not expose a member's private About Me/user bio, and server description is only available where the server has one and Discord returns it. Those fields are not fabricated. Member lookup is by ID rather than global username search. Aster cannot see hidden channels, bypass permissions, or enumerate information Discord does not provide. Forum/thread actions require the relevant channel permissions (typically View Channel, Read Message History, Send Messages, Create Public Threads, Send Messages in Threads and/or Manage Threads). All server operations remain allowlist-scoped.


## Aster 1.0.1

- Main Companion screen is dashboard-first. Native controls are hidden by default and can be expanded without permanently taking half the display.
- The mobile dashboard uses a single page-level vertical scroll surface instead of nested message/log scroll panes.
- Companion includes a **Test alerts** action that queues a diagnostic event through the authenticated `127.0.0.1:8787/api/companion/test` endpoint; the foreground polling service retrieves it through the same queue used for real alerts.
- Aster alert delivery no longer depends on Android's NotificationListenerService or Notification Access. Companion polling health is exposed at the authenticated `127.0.0.1:8787/api/companion/health` endpoint.
- Direct messages from configured authorised users now trigger native alerts. Mentions and replies in allowlisted servers continue to trigger alerts.
- The dashboard and terminal share a permission-enforcing Discord service for message sends/replies, Aster-authored message edits, and reactions. Each write rechecks the server allowlist and current bot permissions.
- Server Explorer now shows category membership, server banner, and the names of channel-level allow/deny permission overwrites.
- The AI provider remains `mock`; no remote API/MCP server, model calls, or paid services are enabled.


## Aster 1.1.0 local API and MCP

Aster 1.1.0 adds a loopback-only REST API on `127.0.0.1:8788`, an interactive OpenAPI 3.1 reference at `/docs`, and a local MCP stdio server. REST/MCP write tools create expiring proposals; Aster Companion is the approval surface. Existing dashboard and notification polling remain separate. See [the Aster 1.1.0 technical guide](docs/ASTER-1.1.0.md) for setup, credentials, MCP client configuration, routes, permissions and troubleshooting.


## Aster backup command (1.1.1)

Run `Backup`, `BackUp`, `Bkup`, `SaveAster`, `Snapshot` or `ArchiveAster` in Termux. Prefix-compatible forms include `Aster Backup`, `Aster Back Up`, `Aster Save`, `Aster Snapshot`, `Aster Archive` and `Aster Bkup`. The Termux:Widget contains just one entry: **Backup**.

Backups are written to your phone's shared internal storage at `Internal storage/Aster/Aster-Backups/` (Termux path: `~/storage/shared/Aster/Aster-Backups/`). If shared storage is not available, run `termux-setup-storage`, grant Termux storage permission, and retry. The command verifies the compressed archive before reporting success, uses Android shared-storage access controls (which do not provide reliable per-file chmod isolation), and excludes `.git`, `node_modules`, and both supported backup-folder names to prevent recursive backup growth. Archives include local configuration and credentials, so keep them private. Restore manually only after stopping Aster and checking the archive contents.


## Aster 1.1.5 — expanded REST API and MCP Server Explorer

Aster 1.1.5 expands the local API and MCP stdio surface for richer server inspection:

- **Server Explorer snapshot:** server profile (icon, banner, owner, verification/boost metadata and features), category hierarchy, visible channels, channel permission overwrites, role hierarchy/permission bitfields, custom emojis and stickers.
- **Dedicated inventory endpoints:** guild custom emojis and stickers, with availability, animation, managed status, format, tags and emoji role restrictions.
- **Channel detail:** type, topic, parent category, slowmode, voice metadata and effective bot permissions.
- **Enriched message history:** browse up to 50 latest messages or fetch one message by ID. Responses include author/profile metadata, timestamps, replies/references, mentions, embeds and fields, attachments, stickers, reaction counts, and safe component labels/links. Component custom IDs are never exposed and Aster cannot click another user's controls.
- **Thread explorer:** active threads under a visible parent channel, with owner, lock/archive state, creation and activity counts.
- **New MCP tools:** `aster_get_server_explorer`, `aster_list_guild_emojis`, `aster_list_guild_stickers`, `aster_get_channel_details`, `aster_get_channel_messages`, `aster_get_channel_message`, and `aster_list_active_threads`.

New REST routes are documented in the local OpenAPI 3.1 reference at `http://127.0.0.1:8788/docs`. Message history requires both **View Channel** and **Read Message History**. Every read remains restricted to allowlisted guilds and channels visible to Aster; message history is capped at 50 per request. The MCP server remains stdio/local-only. Rich embed sends (up to five validated embeds) and Unicode/custom emoji reactions are now available as proposal tools; they still require explicit Companion approval. No privileged Server Members intent, bulk member enumeration, remote listener, model calls or direct MCP write execution are introduced.


## Windows desktop support (1.1.7)

See [Windows installation and usage](docs/WINDOWS.md). Windows 10/11 x64 is supported through Aster.exe (desktop Companion), Aster.cmd (Command Prompt and PowerShell), and the windows PowerShell command runner. The packaged build includes a private Node.js runtime and production dependencies. REST API and dashboard remain loopback-only; MCP remains stdio-only. Android/Termux support is retained.


## Aster 1.1.7 — Windows Companion tray support

The Windows desktop Companion can optionally remain in the system tray when its window is closed. The option is unchecked by default and applies to the current session. The tray menu can reopen the app, refresh pending actions, or exit completely. After the first successful Companion connection, it checks for new approval proposals every 60 seconds. Notifications show only the number of new proposals and a generic prompt; they never expose message contents or previews. Notifications can be disabled independently for the current session. The first successful connection establishes a baseline without notifying about older pending proposals. Android/Termux behavior is unchanged.

## Aster 1.1.8 — API and MCP hardening

- MCP requests are bounded by a 10-second timeout and a 1 MiB response ceiling, with local-origin and route confinement.
- MCP read tools and proposal tools expose explicit protocol safety annotations.
- REST API reports Discord rate limits and upstream service failures with appropriate status codes.
- Android Companion version: **1.1.8** (version code **32**).
- See [Aster 1.1.8 release notes](docs/ASTER-1.1.8.md).


## Aster 1.1.9 — Memory, Storage and Server Historian

Aster now initialises a private local `Memory/` directory before accepting Discord events. Protected core identity, authority and security instructions load at boot. Curated Markdown records have stable IDs, scope, provenance and revisions; high-volume server events and message revisions are stored in append-only JSONL archives nested inside each server's own folder. Startup snapshots compare guild metadata, channels, roles, emojis and stickers against the previous snapshot. New REST and MCP read tools expose allowlisted server memory and archive history. Android/Termux and Windows backups include Memory. Cloud sync and AI provider calls remain deferred. See [Aster 1.1.9 release notes](docs/ASTER-1.1.9.md) for coverage limits, required Discord intents and privacy notes.


## Aster 1.2.5 — SQLite Memory engine

Aster now uses a single local SQLite database at `Memory/aster-memory.sqlite` as the authoritative store for curated records, protected Core instructions, identity settings, record revisions, server events, message revisions and guild snapshots. The engine uses transactional writes, restrictive local file permissions, scoped indexes, optional FTS5 full-text search with a safe fallback, and integrity/optimization tools. Legacy Markdown and JSONL files are intentionally not imported; they are left untouched but are no longer read by the active Memory service. No AI provider or cloud sync is enabled. See [Aster 1.2.5 release notes](docs/ASTER-1.2.5.md).
