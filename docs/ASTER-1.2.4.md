# Aster 1.2.4 — Companion control center and persistent identity

## Release intent

1.2.4 turns the existing private Companion chat and identity foundations into usable owner controls across Android, the local dashboard and Windows. Identity settings are saved locally and loaded at startup. The Android Companion's WebView dashboard receives the new controls; Windows receives a native private chat and activity-mode interface.

Android/Termux remains the primary runtime. Windows 10/11 remains supported. Android Companion version: 1.2.4 (versionCode 37). Windows Companion assembly/file version: 1.2.4.

## Persistent identity settings

- Activity mode (balanced, focused, creative or quiet) is persisted locally.
- Server purpose and communication style are stored independently per Discord guild ID.
- Each server profile field is limited to 500 characters; control characters are removed.
- Profile reads and writes are scoped to one explicitly allowlisted guild.
- Only the configured owner can change activity mode; only the configured creator can change server profiles.
- A profile can be cleared for one guild without affecting any other server.
- Settings are stored under the local Memory root at Memory/Identity/settings.json, included in local Aster backups, and never synced to a cloud service.
- Writes use a private temporary file and atomic rename. Symlinked settings files/directories and malformed existing JSON are rejected rather than followed or silently overwritten.
- Existing installations without this file retain the balanced default mode and empty server profiles.

## Companion identity controls

The dashboard/Android WebView provides:
- Current activity mode and persistence status.
- Save activity mode.
- Select an allowlisted server and read its profile.
- Edit server purpose and communication style.
- Save or clear the selected server's profile.
- Status and errors are shown in the UI; failed saves are not reported as successful.

New local API routes:
- GET /api/v1/identity/status
- GET /api/v1/identity/server-profile?guildId=<id>
- POST /api/v1/identity/mode
- POST /api/v1/identity/server-profile
- POST /api/v1/identity/server-profile/clear

The dashboard exposes equivalent session-authenticated local routes. Identity mutations require an authenticated Companion plus a configured, authorised owner. Server profiles additionally require an allowlisted guild. The routes are documented in OpenAPI.

## Windows Companion

The native Windows Companion now includes:
- Private chat input and send action, routed through the existing local Agent runtime.
- A selectable activity mode and explicit save action.
- Identity status refresh on launch.
- Separate windows-companion chat session scope.
- Clear indication when the provider is disabled; no model request is made in that state.
- The existing pending proposal list, approval confirmation, tray controls and notifications remain intact.

Windows API helper commands support agent status/chat, identity status/mode and server profile operations. Server profile editing remains available in the dashboard as well.

## Reliability and privacy

- Identity settings are loaded before Discord event processing and become part of the protected context assembled for Aster.
- Activity mode only changes communication guidance; it cannot alter authority, security, permissions, provider activation or autonomy policy.
- Server profiles are reference context for one guild only and cannot override protected Core identity or security rules.
- Dashboard identity changes require the dashboard's authenticated session, same-origin requests, JSON content type and rate limiting.
- The loopback API continues to bind only to 127.0.0.1.
- No new network listener, cloud sync, remote MCP transport or external service is added.
- Existing chat sessions remain temporary and process-scoped. This release does not create permanent chat transcripts.
- Existing Discord write proposals still require explicit Companion approval.

## Provider and cost boundaries

- AI remains disabled; no model calls or provider adapters are activated.
- No paid services, billing, paid fallback or API keys are introduced.
- The Windows and Android chat interfaces use the existing provider-neutral runtime; while disabled, they store the user message in the temporary session and clearly report that no model request was made.
- No automatic personality inference or provider-driven Memory extraction is introduced.

## Validation

CI must cover:
- Identity persistence, restart loading, server isolation, creator/owner gating, clear operations and malformed-file handling.
- API and dashboard authentication, same-origin protections, guild allowlists and activity-mode updates.
- JavaScript syntax, complete Node tests and production dependency audit.
- Android debug and signed release APK builds.
- Windows PowerShell parsing, C# Companion compilation and portable package assembly.
- Regression coverage for proposal approval, notification polling, Memory, MCP, backups and command dispatch.

After merge, the device still needs Update, then Update App, then Run. The merge does not update an existing Termux installation automatically.
