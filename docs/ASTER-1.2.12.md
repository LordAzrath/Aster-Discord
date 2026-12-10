# Aster 1.2.12 — Android Companion redesign

## Scope
This release redesigns the Android Companion only. Windows Companion changes remain scheduled for 1.2.13.

## Navigation
The native app has six persistent tabs: Home, Chat, Activity, Tools, Devices and Settings. Home is the default opening page, and the opening tab can be changed in Settings.

## Home
- Configurable cards: Aster Status, Quick Actions, Recent Activity, Notifications, Termux, Tasks and Updates.
- Card visibility, ordering and individual card density are persisted in Companion-private preferences.
- Quick actions can be selected independently.
- Display density and default opening tab are configurable.
- Process status is reported as running/stopped only after a fresh Termux status result. Discord gateway connectivity is not inferred from process state.

## Chat
- Dedicated conversation-style screen with a scrollable history area and a bottom composer.
- The provider-not-connected state is explicit. No mock AI responses are generated.
- AI provider selection and model connectivity remain in the 1.3.x roadmap.

## Activity and Tools
- Bounded local history records outcomes from Companion-initiated Termux commands.
- Activity history is separate from Aster's security audit records.
- Tools groups commands, approvals, terminal, files, clipboard, shortcuts, Memory/task dashboard entry points and notification controls.
- Tool favourites are stored locally in the Companion.

## Devices
- Termux, Android permissions, notifications, widgets, Quick Settings, Shizuku and optional Termux:GUI are grouped in one place.
- Termux:GUI and Shizuku remain optional.
- Notification credentials are stored through Android Keystore. Existing legacy notification tokens are migrated when possible.
- Widget and Quick Settings state use recently verified process status, not the last requested operation.
- Multiple file selection and ACTION_SEND_MULTIPLE sharing are supported for metadata-only inspection.
- Folder indexing runs off the main thread and remains bounded to 200 immediate children; a local index browser and shareable diagnostic summary are available.

## Reliability and safety
- Termux commands use a bounded in-app queue with duplicate suppression and explicit progress/result feedback.
- A timeout pauses the queue instead of silently launching more work.
- Sensitive or owner-entered shell commands remain explicit user actions.
- The updater uses a lock and identifies its own stash before dropping it.
- Both Termux:Boot setup entry points delegate to one installer.
- Existing Aster databases, bot credentials and local configuration are preserved.

## Testing notes
Build and device validation are required before declaring this release ready. The Android Companion must still be exercised on the owner's POCO/HyperOS device; CI build success alone cannot establish runtime behaviour.
