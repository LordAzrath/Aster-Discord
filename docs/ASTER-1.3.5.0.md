# Aster 1.3.5.0 — Windows Companion parity

This is a coordinated Android and Windows release. Both Companion apps are version 1.3.5.0; Android version code is 77.

## Android Companion

- Version 1.3.5.0 (version code 77).
- Added Stop and live activity summaries to Chat, plus confirmed conversation deletion alongside rename and fork.
- Preserved the selected page during device rotation instead of returning to Home.

## Windows Companion

- Expanded native navigation to eight tabs: Home, Chat, Activity, Tools, Devices, Work, Code and Settings.
- Added multi-session Chat history, new/rename/fork/delete conversation controls, per-session draft persistence, a Stop button that aborts active provider requests, and live MCP activity summaries.
- Added shared request cancellation and activity-status APIs. Activity summaries report observable stages and tool names only; private model chain-of-thought is never exposed and summaries do not trigger extra model calls.
- Prevented Android activity recreation on orientation changes and rebuild the current page while retaining its selected tab and scroll state.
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
