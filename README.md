# Aster

Aster is a private, local-first Discord bot and control centre for Android and Windows. It brings Discord server tools, a local dashboard, an authenticated REST API, an MCP interface and native Companion apps together in one self-hosted project.

Source release: **1.3.6.5** · Node package **1.3.6.5** · Android Companion **1.3.6.5** (version code **83**) · Windows Companion **1.3.6.5**

Requires Node.js **22.13 or newer** for the built-in SQLite engine.

[Latest release and installers](https://github.com/LordAzrath/Aster-Discord/releases/latest) · [Release history](CHANGELOG.md) · [Windows guide](docs/WINDOWS.md)

## Discord awareness and server inspection

Aster can monitor presence/activity metadata when the optional privileged **Presence Intent** is enabled in the Discord Developer Portal and `DISCORD_PRESENCE_INTENT=true` is set locally. Typing indicators are short-lived, in-memory signals only. Presence is a partial Gateway cache, not a complete or guaranteed live member directory. Neither presence nor typing data is written to Memory.

The MCP tools can inspect a joined server's recent social-awareness cache, invite metadata (requires Manage Server) and webhook metadata (requires Manage Webhooks). Webhook tokens are never returned. Muse reads are locked to its paired server; Aster's own AI works in any joined server.

Aster's protected identity now includes a steadier conversational character: thoughtful, curious, composed, quietly witty and candid. The owner can also select the **personable** activity mode. Personality affects expression, not authority, permissions or claims of human experience.

## Muse integration

Aster 1.3.6.5 builds on the independent MCP Streamable HTTP gateway for external AI clients such as Meta Muse. Muse connects directly to Aster's shared capability layer with full normal-AI parity (60 tools: all 50 normal-AI tools including Memory/Historian and the Code workspace, plus deliveries, tasks, identity, visibility, agent status, action preview, full tool registry, bridge status, agent chat with Aster itself and AutoMod rule listing) and does not call Flash, Specialist, Companion or Fallback. The four-role model architecture remains unchanged. The gateway is disabled by default, binds only to `127.0.0.1:8790`, pairs with a regenerating one-time code locked to a single Discord server, and has pause/kill-switch/revoke controls. See [Aster 1.3.6.5 release notes](docs/ASTER-1.3.6.5.md), [Aster 1.3.6.4 setup and security](docs/ASTER-1.3.6.4.md) and the [Muse bridge guide](docs/MUSE-BRIDGE.md) before connecting a remote client. Reach it remotely only through Tailscale Serve HTTPS to port 8790 with exact `ASTER_MUSE_MCP_ALLOWED_HOSTS` configuration; never expose Aster's local REST API on port 8788.

Commands: `Aster Muse Status`, `Aster Muse Setup`, `Aster Muse On`, `Aster Muse Off`, `Aster Muse Pair [serverId]`, `Aster Muse Pause`, `Aster Muse Resume`, `Aster Muse Test`, `Aster Muse Serve [On|Status|Off]` and `Aster Muse Revoke` (bare `Aster Muse` shows status). Inside the Aster directory every command also works without the prefix — `Muse On`, `Muse Pair`, `Muse Status` and so on — because `Aster <command>` only enters the Aster directory and then runs the bare command; `Aster` on its own just enters the directory.

## Model profile

Aster uses **Architect 1** only: four free OpenRouter roles with deterministic task routing. Use the Termux Widget shortcut **Model** to inspect the active models. There is no paid profile or profile-switch command.

## Approval and moderation controls

The Android Companion renders pending approvals and task checkpoints inline on Home. The Work tab combines the full task list and owner approval queue, with exact previews and per-request approve/reject controls. Successful button presses no longer spawn grey Toast boxes: controls use a subtle Aster-coloured ripple, and errors use a themed dialog.

Aster's moderation catalogue covers:
- Kick, ban, unban, timeout and clear timeout.
- Delete an exact selected set of up to 100 messages (Discord may skip messages older than 14 days).
- Change or clear a member nickname; add/remove a member role.
- Mute/unmute, deafen/undeafen, move and disconnect voice members.
- Create, edit and delete channels; create, edit and delete roles. Reorder channels and roles within Discord's supported hierarchy.
- Set and remove member/role permission overwrites.
- Update supported server moderation settings, including verification level, explicit-content filtering, notification defaults and AFK/system/rules/community channels.
- Create, edit, enable/disable and delete message-send AutoMod rules (keyword, spam, keyword-preset and mention-spam triggers; block, alert and timeout actions).
- Archive/unarchive, lock/unlock and delete threads.
- Prune inactive members using a 1–30 day threshold and optional role filters.

Supported moderation and structure actions execute autonomously for the configured owner after live Discord permission and role-hierarchy checks at execution time; no approval prompt is created. Routine timeouts remain capped at five minutes. Discord does not let bots create or delete servers, bulk member listing requires the privileged Server Members Intent, and Discord API permissions still determine which actions Aster can perform.

## 1.3.3.12 autonomy and interface parity

Passive autonomy is event-driven rather than a fixed five-minute follow-up loop. Aster batches incoming events, explicitly decides whether there is a worthwhile action, and selects its next decision interval between 3 and 30 minutes. No-action is a normal outcome; malformed or non-structured decisions fail closed and do not create a Companion message. The Companion Activity page now exposes both runtime and maintenance logs, matching the browser dashboard's two-log view.

Free-model inference is limited locally to 20 requests per rolling minute and 50 per UTC day. Authenticated Companion API clients retain their separate 500-request rolling-minute and 100,000-request daily allowance. These are local ceilings only: upstream OpenRouter and Discord quotas remain independent.

## What Aster does

- **Discord bot:** connects to Discord, provides slash commands and works in any joined server, with owner-only local administration.
- **Server explorer:** browse captured messages and channel information, inspect members and roles where permissions allow, and work with threads, forums, reactions, emojis, stickers and rich message composition.
- **Local control centre:** responsive browser dashboard for status, Discord exploration, access controls, activity, Memory, notifications and system operations.
- **Android Companion:** native eight-tab app (Home, Chat, Activity, Tools, Devices, Work, Code and Settings) with Termux controls, widgets, Quick Settings integration, notification support, diagnostics, shortcuts and theme customisation. The optional floating overlay has been removed.
- **Companion chat recovery:** preserve the selected tab and scroll position across rotation, avoid rebuilding chat on resume, and retain a local cache of the last 30 messages across the five most recently opened conversations while the server archive is unavailable.
- **Windows Companion:** native eight-tab desktop app (Home, Chat, Activity, Tools, Devices, Work, Code and Settings) with service controls, update, backup, diagnostics, logs, approvals, tray support, file/folder selection, clipboard and terminal tools, theme/display settings, keyboard shortcuts and direct dashboard/Memory entry points.
- **Memory:** local SQLite-backed records, search, revisions, event/message history, integrity checks and owner-controlled maintenance.
- **Automation interfaces:** loopback-only REST API with a persistent SQLite request budget and MCP stdio server. Supported Discord actions, including moderation and structure changes, execute autonomously after live Discord permission and role-hierarchy checks; there is no owner approval prompt.
- **Architect 1 model routing:** Flash, Specialist, Companion and Fallback roles share one protected Aster identity and deterministic task routing. Ordinary conversation goes directly to the selected model without MCP startup or tool-catalogue enumeration. When a request needs live information or an action, Aster connects to its local MCP process, reuses the cached tool catalogue and supplies a relevance-ranked subset of tool schemas. Member allowlists are retired (Aster serves all members of joined servers; local administration stays owner-only); live permission checks, explicit external-processing consent and provider quotas remain enforced.

Aster is designed to run locally. The bot, dashboard, API, Memory database and credentials remain on the device or computer where Aster is installed. It does not require a paid AI service or cloud-hosted control plane.

**Companion notifications:** Connect alerts use authenticated polling through `/api/companion/events` and `/api/companion/health` on the local dashboard service. Android Notification Access is optional and applies to the separate notification-listener integration; it is not required for Discord alert polling.

## Download

### Windows

**[Download Aster for Windows](https://github.com/LordAzrath/Aster-Discord/releases/latest)**

Download `install-windows.ps1` and `SHA256SUMS.txt` from the
[latest release](https://github.com/LordAzrath/Aster-Discord/releases/latest),
verify the script against the checksums, read it, then run it:

~~~powershell
Get-FileHash .\install-windows.ps1 -Algorithm SHA256   # compare with SHA256SUMS.txt
notepad .\install-windows.ps1                          # inspect before running
.\install-windows.ps1                                  # or pin: .\install-windows.ps1 -Version vX.Y.Z.W
~~~

The installer downloads the versioned release ZIP and verifies its SHA-256
against `SHA256SUMS.txt` before installing; it refuses unverified packages.
Do not pipe a remote script straight into PowerShell (`irm ... | iex`).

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
npm ci
cp .env.example .env
nano .env
npm run deploy:commands
~~~

4. Enter your Discord application ID and bot token in the local .env file. Keep it private.
5. Install the signed Companion APK from the [latest GitHub Release](https://github.com/LordAzrath/Aster-Discord/releases/latest). Grant only the Android permissions required for the features you use.
6. Install the Termux command and widget shortcuts (the installer creates globally usable `Aster` prefix commands and self-locating `Aster ...` widgets):

~~~bash
bash scripts/install-termux-shortcuts.sh
source ~/.bashrc
~~~

For an existing Termux installation, use the Update command/script for source updates and Update App when the Android Companion source has changed.

### Source installation

Requirements: Git and Node.js **22.13+**. From a checkout:

~~~bash
npm ci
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
- Member allowlists are retired: Aster serves all members of joined servers; local administration is owner-only. Do not grant the bot Administrator; grant only the permissions enabled features need.
- The dashboard and API are intended for local use and bind to 127.0.0.1.
- Ordinary owner-authorized Memory records can be created, edited, archived (recoverable delete) and restored directly through the authenticated internal MCP Memory tool. These operations do not require a consent prompt; protected Core identity, security and operating instructions remain read-only. Optional review proposals remain available when explicitly requested.
- Discord writes re-check joined-server membership, target permissions, role hierarchy and Discord permissions at execution time, then execute autonomously without an approval prompt.
- Windows setup protects local credentials using account-scoped file permissions and DPAPI where applicable.
- Backups may contain secrets, API credentials and Memory data. Store them securely.
- Review requested Android permissions and keep Termux/Companion components updated.

## Platform differences

Android-specific features include Termux command execution, Termux:Widget, Quick Settings integration, Shizuku support and Android notification channels. Windows provides native process management, tray notifications, filesystem/clipboard tools and Windows shortcuts instead. Shared Discord, dashboard, REST, MCP and Memory capabilities are designed to behave consistently across both platforms.

## Documentation

- [Windows installation and usage](docs/WINDOWS.md)
- [Project documentation](docs/)
- [Release history](CHANGELOG.md)
- [Coordinated release workflow](https://github.com/LordAzrath/Aster-Discord/actions/workflows/publish-release.yml)
- [Security and public-repository readiness](docs/)

## Support and contributions

Report reproducible bugs and request features through [GitHub Issues](https://github.com/LordAzrath/Aster-Discord/issues). Include the platform, Aster version, relevant redacted logs and steps to reproduce. Never include tokens, credentials, private message contents or unredacted backups.

Aster is a personal, independently maintained project: no support is offered,
and there is currently no licence file, so the public source is not licensed
for reuse or redistribution (see [CONTRIBUTING.md](CONTRIBUTING.md) and
[SECURITY.md](SECURITY.md)). Features that depend on platform permissions,
Discord permissions or optional integrations may require additional setup and
may not be available on every device.
