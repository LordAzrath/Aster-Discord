# Aster 1.2.12 — Android Companion redesign

## Scope
This release redesigns the Android Companion only. Windows Companion changes remain scheduled for 1.2.13.

## Navigation
The native app has six persistent tabs: Home, Chat, Activity, Tools, Devices and Settings. Home is the default opening page, and the opening tab can be changed in Settings.

## Home
- Configurable cards: Aster Status, Quick Actions, Recent Activity, Notifications, Termux, Tasks and Updates.
- Card visibility and ordering, individual card sizing, quick-action selection, display density and default opening tab are configurable and persisted in Companion-private preferences.
- Home card ordering uses accessible move-up/move-down controls; Aster Status remains visible.
- Quick actions support service controls, updates, Terminal, Dashboard, health checks, logs, diagnostics and shortcut installation.
- Process status is reported as running/stopped only after a fresh Termux status result. Discord gateway connectivity is not inferred from process state.

## Chat
- Dedicated conversation-style screen with a scrollable history area and a bottom composer.
- The provider-not-connected state is explicit. No mock AI responses are generated.
- AI provider selection and model connectivity remain in the 1.3.x roadmap.

## Activity and Tools
- Bounded local history records outcomes, timestamps, categories and originating surface for Companion-initiated Termux commands.
- Activity supports text search plus outcome and category filters, and displays the newest records first.
- Activity history is separate from Aster's security audit records; clearing it does not erase security audit history.
- Tools groups commands, approvals, terminal, files, clipboard, shortcuts, Memory/task dashboard entry points, notification controls, convenience controls and Discord utilities.
- Tool favourites are stored locally in the Companion. Existing dashboard convenience controls remain available through the dashboard entry point.

## Devices
- Termux, Android permissions, notifications, widgets, Quick Settings, Shizuku and optional Termux:GUI are grouped in one place.
- Termux:GUI and Shizuku remain optional.
- Notification credentials are stored through Android Keystore. Existing legacy notification tokens are migrated when possible.
- Devices reports notification credential, polling heartbeat, last successful poll and recent connection errors separately from Android notification-listener permission.
- Companion API credential presence is reported without exposing the credential. Dashboard and API endpoints are labelled unverified until an authoritative check is available.
- Widget and Quick Settings state use recently verified process status, not the last requested operation.
- Multiple file selection and ACTION_SEND_MULTIPLE sharing are supported for metadata-only inspection.
- Folder indexing runs off the main thread and remains bounded to 200 immediate children; a local index browser and shareable diagnostic summary are available.

## Settings and interaction feedback
- Settings exposes Home card visibility/order, quick actions, card sizing, display density, default opening tab, notification channels, credential management and local-history controls.
- Android Back returns to Home from a secondary tab before exiting the app.
- Returning from Android settings refreshes the visible Companion page so permission changes are reflected.
- UI callback failures are recorded in local Activity history and surfaced to the user; disabled Chat controls explicitly explain that an AI provider is not connected.

## Reliability and safety
- Termux commands use a bounded in-app queue with duplicate suppression and explicit progress/result feedback.
- A timeout pauses the queue instead of silently launching more work.
- Sensitive or owner-entered shell commands remain explicit user actions.
- The updater uses a lock and identifies its own stash before dropping it.
- Both Termux:Boot setup entry points delegate to one installer.
- Existing Aster databases, bot credentials and local configuration are preserved.

## Testing notes
Build and device validation are required before declaring this release ready. The Android Companion must still be exercised on the owner's POCO/HyperOS device; CI build success alone cannot establish runtime behaviour.
