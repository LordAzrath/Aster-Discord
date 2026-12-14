# Aster 1.3.5.0 — Windows Companion parity

This is a Windows-focused parity release. The Android Companion remains at 1.3.4.4 (version code 76); no Android app or APK changes are included.

## Windows Companion

- Expanded native navigation to eight tabs: Home, Chat, Activity, Tools, Devices, Work, Code and Settings.
- Added multi-session Chat history, new/rename/fork conversation controls, per-session draft persistence and explicit model-readiness checks.
- Added Work task listing, task creation, task detail/checkpoint viewing and resume requests.
- Added a Code workspace with file listing, view/edit, and owner-approved create/edit/delete/run proposals. Runtime capability flags are respected; the UI will not request execution when Aster reports it is unavailable.
- Added the Discord Delivery Outbox with create proposals (message or one Code file attachment), approval, send-now, cancel, reschedule and explicit resolution of uncertain outcomes. Uncertain sends are never automatically retried.
- Added direct Work and Code Start Menu shortcuts, plus Ctrl+6 and Ctrl+7 navigation.
- Added a native Windows notification test and a link to Windows notification settings.

## Commands and installation

- Windows resolves command names from the same `scripts/aster-command-map.json` registry as Android, including aliases and multiword word orders.
- The installer creates standalone and Aster-prefixed command shims, Start Menu command shortcuts and direct Work/Code app shortcuts.
- A bare `Aster` opens the project folder. `Aster Update App` installs the latest Windows package while preserving `.env`, `data`, `logs` and `Memory`.
- `Run` remains start-only: it does not install dependencies. `Update` is the source/dependency update path and runs checks.
- Windows boot setup uses an opt-in Startup-folder shortcut. Notification setup opens Windows notification settings; Android-only Termux, Shizuku, Quick Settings and notification-channel controls remain platform-specific.

## Security notes

- Companion API requests remain loopback-only and use the Windows DPAPI-protected Companion credential.
- Code changes and execution remain proposals requiring owner approval.
- Delivery creation and high-impact sends remain owner-approved. An ambiguous delivery outcome must be checked against Discord before manual resolution.
- Existing local configuration, database, logs and Memory are preserved by the Windows installer.

## Version metadata

- Node package/source: 1.3.5.0
- Windows Companion: 1.3.5.0
- Android Companion: 1.3.4.4 (version code 76)
