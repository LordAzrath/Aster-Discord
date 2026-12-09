# Aster on Windows

Aster 1.2.3 adds a native private Aster chat panel to the Windows desktop Companion while retaining the shared local REST API, MCP stdio transport, dashboard, Discord allowlists and approval broker. Aster 1.1.8 hardened the API/MCP transport; 1.1.7 added optional tray residency and privacy-preserving approval notifications; 1.1.6 introduced Windows runtime support. Android/Termux remains the primary platform.

## Requirements

Windows 10/11 x64. Source checkouts need Node.js 20.11+ and Git for Windows for source updates. The packaged Windows build includes a private Node runtime and production dependencies. Normal use does not require administrator rights.

## Install

Extract the complete Aster-Windows-x64 package into a user-writable folder such as %LOCALAPPDATA%\Programs\Aster. Run Aster.cmd setup in Command Prompt or PowerShell. Setup asks for the Discord Application ID and bot token using hidden input, writes .env, restricts .env plus the data and log directories to the current Windows account, and installs dependencies. Never share .env or commit it.

Run Aster.exe for the graphical Windows Companion, or Aster.cmd start to start the bot. After Aster is running, open the desktop Companion and click Connect / Actions; it consumes the Windows-only bootstrap token and stores it with DPAPI. This does not sign out the Android Companion. The executable is portable; extract the complete package before launching it.

## Companion tabs

- **Control Centre:** start, stop, restart, status, update, deploy commands, backup, doctor, logs, dashboard, API docs and setup.
- **Approvals:** view pending proposals and explicitly approve/reject them. Deleting Aster's own message still requires the exact secondary confirmation.
- **Private Aster Chat:** send a private message to the local agent runtime and see its explicit response/status. The Windows Companion uses its independent Windows Companion credential and the authenticated loopback API. It never sends chat content to Discord.
- Chat sessions are temporary, held in the running Aster process, bounded by the existing conversation store, and not written to durable Memory or the Historian. The desktop UI keeps its visible transcript only for the current Companion session. Starting a new chat creates a new session ID; it does not claim to delete the old server-side session before its inactivity expiry.

Until an explicitly approved provider is configured and enabled, the chat panel reports that context may be prepared but model generation is disabled. No model request, paid fallback, or external provider call is made.

## Commands

| Command | Action |
|---|---|
| Aster.cmd setup | First-time configuration |
| Aster.cmd update | Fast-forward source update, install dependencies and run tests |
| Aster.cmd deploy | Register/update Discord slash commands |
| Aster.cmd api-docs | Open the local OpenAPI/Swagger documentation (while Aster is running) |
| Aster.cmd run | Start the installed version without updating packages |
| Aster.cmd start/stop/restart/status | Manage the local bot process |
| Aster.cmd dashboard | Open the dashboard |
| Aster.cmd logs | Follow stdout logs |
| Aster.cmd backup | Create a verified ZIP in Documents\Aster-Backups |
| Aster.cmd doctor | Check Node, config and dependencies |
| Aster.cmd mcp | Run MCP over stdio |

PowerShell can run .\Aster.ps1 <command> or .\windows\aster.ps1 <command>.

## Windows tray and approval notifications

The Companion displays an Aster icon in the Windows notification area. **Keep running in tray when window closes** is opt-in and unchecked by default; when enabled, closing the window hides it instead of exiting. Use the tray icon's context menu to reopen the Companion, refresh pending actions, or exit completely.

After the first successful **Connect / Actions** request, the Companion checks for new proposals every 60 seconds while it remains open or in the tray. Notifications are enabled by default but can be disabled independently for the current session. A notification contains only the number of new proposals and a generic instruction to open the Companion; it never includes message text, previews, server names, or other proposal contents. The first successful connection establishes a baseline and does not notify about old pending proposals.

The tray feature does not keep the Discord bot alive by itself. Aster's bot process is managed separately with Aster.cmd start/stop/restart. Exiting the Companion stops its polling timer; it does not stop Aster.

## API, MCP and security

The dashboard and REST API bind only to 127.0.0.1 on ports 8787 and 8788. No inbound Windows Firewall rule is needed. Do not expose these ports to the LAN or internet.

MCP uses stdio. Configure a local MCP host to launch powershell.exe with -NoProfile -ExecutionPolicy Bypass -File <Aster folder>\windows\run-aster-mcp.ps1. Start Aster once to initialise data\api-credentials.json. The Windows desktop Companion receives its own separate, single-use bootstrap token; it does not invalidate the Android Companion token. MCP writes remain proposals; approval remains an explicit Companion action. Server Explorer, enriched message history, emojis, stickers, threads, embeds and reactions share the same guild allowlist and Discord permission checks.

## Storage

.env, data and logs remain local to the Aster folder. Backups include .env and API credentials, so treat them as secrets. Keep the Aster folder in a location writable by your Windows account.
