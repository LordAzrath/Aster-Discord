# Aster on Windows — 1.3.6.5

**[Download the latest Windows Companion](https://github.com/LordAzrath/Aster-Discord/releases/latest)**.
Download `install-windows.ps1` and `SHA256SUMS.txt` from that release, verify
the script's hash (`Get-FileHash .\install-windows.ps1 -Algorithm SHA256`),
read it, then run `.\install-windows.ps1` (pin a release with
`-Version vX.Y.Z.W`). The installer verifies the versioned ZIP's SHA-256
against `SHA256SUMS.txt` before installing and refuses unverified packages.
Do not pipe a remote script straight into PowerShell (`irm ... | iex`).

The installer downloads the portable Windows release, installs to `%LOCALAPPDATA%\\Programs\\Aster`, adds the folder to the current user's PATH, and creates Start Menu and desktop shortcuts. Existing `.env`, `data`, `logs` and `Memory` are preserved on update. Open a new terminal and run `Aster.cmd setup` for first-time configuration.

The Windows Companion now mirrors Android's eight-tab navigation and Chat controls (saved sessions, rename/fork/delete, Stop and live activity summaries): **Home**, **Chat**, **Activity**, **Tools**, **Devices**, **Work**, **Code** and **Settings**. It includes native service controls, update, backup, diagnostics, logs, private chat, activity mode, Memory maintenance, pending-action approvals, tray support, local file/folder selection, clipboard access, terminal launch, persistent visual themes, Light/Ash Dark modes, display density and default-tab preferences, plus direct **Dashboard** and **Memory Workspace** buttons. The shared browser surfaces contain the Discord explorer, messages/reactions/rich composition, forum/thread tools, access controls, identity profiles, notifications and Memory curation. Windows uses native process controls and tray notifications; Android-only Termux, Shizuku, notification channels, Quick Settings and home-screen widgets remain specific to Android.

Aster 1.1.8 hardens the shared REST API and MCP transport. Aster 1.1.7 improved the Windows desktop Companion with optional tray residency and privacy-preserving approval notifications; Aster 1.1.6 introduced the Windows runtime while retaining the Android/Termux implementation. Both platforms use the same Node.js bot, local REST API, MCP stdio server and dashboard; member allowlists are retired and supported actions execute autonomously after live permission checks.

## Requirements

Windows 10/11 x64. Source checkouts need Node.js 22.13+ and Git for Windows for source updates. The packaged Windows build includes a private Node runtime and production dependencies. Normal use does not require administrator rights.

## Install

Extract the complete Aster-Windows-x64 package into a user-writable folder such as %LOCALAPPDATA%\Programs\Aster. Run Aster.cmd setup in Command Prompt or PowerShell. Setup asks for the Discord Application ID and bot token using hidden input, writes .env, restricts .env plus the data and log directories to the current Windows account, and installs dependencies. Never share .env or commit it.

Run Aster.exe for the graphical Windows Companion, or Aster.cmd start to start the bot. After Aster is running, open the desktop Companion and click Connect / Actions; it consumes the Windows-only bootstrap token and stores it with DPAPI. This does not sign out the Android Companion. The executable is portable; extract the complete package before launching it.

## Commands

| Command | Action |
|---|---|
| Aster setup | First-time configuration |
| Aster Update | Fast-forward source update, install dependencies and run tests; restarts only if previously running |
| Aster.cmd deploy | Register/update Discord slash commands |
| Aster.cmd api-docs | Open the local OpenAPI/Swagger documentation (while Aster is running) |
| Aster Run | Start the installed version without updating packages or installing dependencies |
| Aster Start / Stop / Restart / Status | Manage and inspect the local bot process |
| Aster Dashboard | Open the dashboard |
| Aster Logs | Follow stdout logs |
| Aster.cmd backup | Create a verified ZIP in Documents\Aster-Backups |
| Aster Diagnose | Check Node, config and dependencies |
| Aster MCP | Run MCP over stdio |
| Aster Update App | Download and install the latest Windows package, preserving local data |

PowerShell can run .\Aster.ps1 <command> or .\windows\aster.ps1 <command>. The desktop Companion includes service, update, backup, diagnostics, log and dashboard controls, an authenticated pending-action inbox with explicit approve/reject and extra deletion confirmation, a Work tab for Agent Tasks and Code/Discord approval routing, and a Code workspace with file view/edit/create/delete applied immediately; Code files are never executed by Muse. Its token is protected with Windows DPAPI for the current Windows account.

## Windows Companion interface (1.3.5.0)

The Chat tab mirrors Android's saved multi-session history, new/rename/fork controls, per-session drafts and model-readiness checks. The Work tab mirrors Android task management, checkpoint details, resume controls and Discord delivery outbox operations. The Code tab supports file listing, view/edit/create/delete and runtime availability reporting. Changes apply immediately; execution stays disabled for Muse. Settings include native Windows notification testing and Windows notification preferences.

Keyboard shortcuts: **Ctrl+1** Dashboard, **Ctrl+2** Memory Workspace, **Ctrl+3** Status, **Ctrl+4** Logs, **Ctrl+5** pending approvals, **Ctrl+6** Work and **Ctrl+7** Code. Start Menu shortcuts can open Work and Code directly.

## Windows tray and approval notifications (1.1.7)

The Companion displays an Aster icon in the Windows notification area. **Keep running in tray when window closes** is opt-in and unchecked by default; when enabled, closing the window hides it instead of exiting. Use the tray icon's context menu to reopen the Companion, refresh pending actions, or exit completely.

After the first successful **Connect / Actions** request, the Companion checks for new proposals every 60 seconds while it remains open or in the tray. Notifications are enabled by default but can be disabled independently for the current session. A notification contains only the number of new proposals and a generic instruction to open the Companion; it never includes message text, previews, server names, or other proposal contents. The first successful connection establishes a baseline and does not notify about old pending proposals.

The tray feature does not keep the Discord bot alive by itself. Aster's bot process is managed separately with Aster.cmd start/stop/restart. Exiting the Companion stops its polling timer; it does not stop Aster.

## Muse integration

The Settings tab includes Muse status, setup, enable, disable, pair, pause, resume, test and credential-revocation controls. Muse is an independent MCP client of Aster's shared capability layer with full normal-AI parity; it does not call the four Aster model roles. The Streamable HTTP gateway binds only to `127.0.0.1:8790`, pairs with a regenerating one-time code locked to a single server, and remains disabled by default. Use `Aster Muse Setup` for instructions, `Aster Muse On` to enable it and `Aster Muse Pair` to generate a pairing code. Reach it remotely only through Tailscale Serve HTTPS to port 8790 plus exact `ASTER_MUSE_MCP_ALLOWED_HOSTS` configuration; do not expose the local REST API on port 8788. See [the 1.3.6.5 release notes](ASTER-1.3.6.5.md), [the 1.3.6.4 guide](ASTER-1.3.6.4.md) and [Muse bridge guide](MUSE-BRIDGE.md).

## API, MCP and security

The dashboard and REST API bind only to 127.0.0.1 on ports 8787 and 8788. No inbound Windows Firewall rule is needed. Do not expose these ports to the LAN or internet.

MCP uses stdio. Configure a local MCP host to launch powershell.exe with -NoProfile -ExecutionPolicy Bypass -File <Aster folder>\windows\run-aster-mcp.ps1. Start Aster once to initialise data\api-credentials.json. The Windows desktop Companion receives its own separate, single-use bootstrap token; it does not invalidate the Android Companion token. Supported MCP writes execute autonomously after live Discord permission and hierarchy checks. Muse connects separately to the 8790 gateway (60 tools incl. Memory/Historian, Code, deliveries, tasks, identity, visibility, preview, registry, bridge status, agent chat and AutoMod rule listing, locked to the paired server).

## Storage

.env, data and logs remain local to the Aster folder. Backups include .env and API credentials, so treat them as secrets. Keep the Aster folder in a location writable by your Windows account.

## API and MCP hardening (1.1.8)

The shared MCP client enforces a local-only API origin, a 10-second request timeout, and a 1 MiB response ceiling. Read tools advertise read-only protocol metadata; write tools execute autonomously after live checks. Discord rate limits and upstream service failures are surfaced as appropriate API status codes. These protections apply equally to Windows and Android/Termux.


## Private chat and identity controls (1.2.4)

The native Windows Companion now provides a private message box for the local Aster Agent runtime and a selector for the four owner-controlled activity modes (balanced, focused, creative and quiet). The selected mode is saved in Aster's local SQLite Memory database and survives a restart. If no approved AI provider is active, the Companion clearly reports that the message was received but no model request was made.

Server-specific identity profiles (purpose and communication style) can be inspected, saved and cleared in the local dashboard. They are isolated by allowlisted Discord server ID and can only be changed by the configured creator. Windows API helper commands also support the profile endpoints for future native controls.

All Companion API requests remain loopback-only and use the independent Windows Companion credential protected with Windows DPAPI. No cloud service, paid model, or external network connection is added.


## SQLite Memory controls (1.2.5)

The Windows Companion includes **Memory status**, **Verify Memory** and **Optimize Memory** actions. Status and integrity checks use the authenticated local API. Optimization is accepted only from the authenticated Windows Companion credential when the configured owner is authorised. The database remains local in the private `Memory/aster-memory.sqlite` file; it is included in normal Aster backups. Source checkouts require Node.js 22.13+ for the built-in SQLite runtime; the portable package includes its own supported Node runtime.
