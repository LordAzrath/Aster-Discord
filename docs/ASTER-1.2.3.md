# Aster 1.2.3 — Windows Companion private chat

## Release intent

Aster 1.2.3 completes the private Companion conversation surface on Windows. The Windows desktop Companion now has dedicated Control Centre, Approvals and Private Aster Chat tabs. Android/Termux remains the primary platform; the existing local dashboard and Android Companion private chat remain available.

This release does not activate an AI provider. Chat is connected to the local provider-neutral agent runtime; with the default disabled runtime it prepares scoped context and returns an explicit disabled status. No external model call or paid fallback occurs.

## Windows Companion

- Reorganised the desktop Companion into three clear tabs: Control Centre, Approvals and Private Aster Chat.
- Added authenticated agent status and private chat requests through the existing loopback-only REST API.
- Uses the independent Windows Companion credential, protected at rest with Windows DPAPI.
- Chat requests are accepted only for an authenticated Companion client and a configured, authorised owner.
- Each new desktop chat starts a fresh bounded session ID. The visible transcript is kept only in the Companion UI for its current session.
- Chat text is not sent to Discord and is not written into durable Memory or the Server Historian.
- The UI clearly reports when model generation is disabled; it does not imply that Aster has generated a response when only context preparation occurred.
- Existing tray residency, privacy-preserving approval notifications, explicit approve/reject controls and deletion confirmation remain intact.

## Version alignment

- Node package: 1.2.3.
- Android Companion: 1.2.3, versionCode 35.
- Windows Companion assembly: 1.2.3.

## Security and cost boundaries

- REST API and dashboard remain loopback-only.
- Windows chat uses the existing authenticated Companion API scope; no public endpoint or new network listener is introduced.
- No arbitrary shell access, filesystem access or autonomous Discord administration is added.
- Existing owner authentication, guild allowlists, proposal approval and exact deletion confirmation remain in force.
- No provider adapters, credentials, external model calls, paid services, cloud sync or Make credits are introduced.

## Validation

CI must pass:
- Full Node test suite and production dependency audit.
- JavaScript and shell syntax checks.
- Windows PowerShell syntax validation.
- Windows desktop Companion publish and portable x64 package assembly.
- Android debug APK and signed Companion APK build.
- Tests asserting the Windows chat panel uses the authenticated local API and keeps the existing approval/tray protections.

Device-side installation and acceptance on Android/Termux and Windows remain pending until tested on the user's devices.
