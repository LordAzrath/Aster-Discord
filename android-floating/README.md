# Aster Companion App 1.3.6.5

The Android app is named **Aster Companion App**. Version 1.3.6.5 keeps a Muse Integration section to Settings with status, setup, enable, disable, pair (one-time pairing code), pause writes, resume, test, Serve status and credential-revocation controls (60 tools, paired-server locked). These controls dispatch through TermuxBridge to the Muse CLI; Muse remains a separate MCP client and does not route through the four Aster model roles. Version 1.3.5.0 includes a native eight-tab interface: Home, Chat, Activity, Tools, Devices, Work, Code and Settings. Home cards can be reordered, shown or hidden, and individually resized; quick actions, display density and the default opening tab are configurable. The Chat page connects to Aster’s local authenticated Companion API and uses the AI runtime configured in Termux. Open conversations refresh in the background so unsolicited Aster messages appear without reopening the chat. The Work tab combines persistent Tasks and owner Approvals. The Code tab lists, views and edits files in Aster's separate Code workspace; file creation, edits and deletion apply immediately; execution is disabled for Muse. Python execution uses verified local Bubblewrap isolation on supported Linux hosts. Android/Termux can optionally use a configured Piston-compatible remote runner, but only after explicit external-processing consent; approved Code workspace files are uploaded to that endpoint and its isolation policy is not independently verified by Aster. Work also includes an autonomous Discord delivery outbox for timed messages, one-shot openers and Code file attachments. Provider credentials remain on the Termux side and are never embedded in the APK. The existing local dashboard remains available from Tools.

## Requirements

- Android 8.0 (API 26) or newer. The current build targets Android 15 (API 35); newer Android/HyperOS versions still need device testing.
- Termux installed from a supported source, with the Aster repository cloned to `~/Aster`, dependencies installed, and `.env` configured locally.
- For command execution and result callbacks, Termux 0.109+ with its RUN_COMMAND service.


## One-time Termux setup for app launch

Termux deliberately blocks external apps from executing shell commands by default. To enable the Aster launcher:

1. In Termux, run:

   ```sh
   mkdir -p ~/.termux
   touch ~/.termux/termux.properties
   grep -q '^allow-external-apps=true$' ~/.termux/termux.properties || echo 'allow-external-apps=true' >> ~/.termux/termux.properties
   termux-reload-settings
   ```

2. Open Android Settings → Apps → Aster Companion App → Permissions → Additional permissions, and grant **Run commands in Termux environment**.
3. No **Display over other apps** permission is required; the optional floating overlay was removed. Keep Termux's RUN_COMMAND permission enabled for command execution.
4. Install or update the Termux project using the README instructions.

This is a powerful Android permission: it lets this app execute commands inside Termux with Termux's permissions. Do not grant it to apps you do not trust. Termux also requires `allow-external-apps=true`; both safeguards are intentional. If you already installed the app but commands fail, run `cd ~/Aster && bash scripts/configure-termux-companion.sh` inside Termux, check the Android permission again, then tap **Diagnose** in the Companion.

## Use

1. Open **Aster Companion App**. The native Home screen is the default opening page. Use the eight-tab navigation to access Chat, Activity, Tools, Devices, Tasks, Approvals and Settings. Opening the app does not start or restart the bot.
2. Tap **Start** when you want to start Aster, or **Status** to check its actual process state. The app waits for Termux's result callback and shows stdout/stderr, exit code and internal error state.
3. The floating overlay was removed in 1.2.16. No Display over other apps permission is required.
4. The dashboard connects to the local service at `http://127.0.0.1:8787`. Aster must be running for Discord data to appear.
5. Use **Open dashboard in browser** for the full dashboard. The normal installed app remains the primary interface.

The dashboard can show server membership, accessible channels, the latest 30 messages from a readable channel, live incoming activity, and send/reply controls. The owner access panel can authorise Discord user IDs and allow or block servers. Access changes are stored locally in `~/Aster/data/access-control.json` and apply immediately.

The app does not contain or request the Discord bot token. The token remains in Termux's local `.env` file. The app talks to Termux using its documented RUN_COMMAND interface and to Aster over localhost only.

## Current notification paths (1.3.1.1)

Aster has two distinct local notification paths:

- **Connect alerts** uses the authenticated Companion polling service against the Aster dashboard API at `127.0.0.1:8787`. Test alerts are queued through `scripts/test-native-notifications.sh`. The Android token is stored with Android Keystore; the Termux-side token file is restricted to owner access.
- **Notification inbox / listener integration** is a separate optional Android notification-listener feature and may use the legacy local bridge on `127.0.0.1:8789`. It is not required for Discord alert polling.

Older 0.9.x release notes below describe the historical implementation at the time and should not be used as current setup instructions.

Brand reference: [Aster Minimal Brand Guide](../docs/ASTER-BRAND-GUIDE.md).

## Termux command controls

The Companion organises commands under Home quick actions and Tools. The Devices tab contains Termux, notification, widget and Android integration controls. The Activity tab records Companion command outcomes locally. Each fixed command is allowlisted in the app and sent as a separate Termux background command. The Companion interprets Termux's documented result bundle, including its `Activity.RESULT_OK` internal-error success sentinel, and shows command output without exposing routine exit-code metadata. The **Terminal** tool remains available for commands explicitly entered by the device owner; interactive programs such as editors still need the Termux terminal.

The **Diagnose** command runs `scripts/aster-doctor.sh`. It checks the Aster folder, local `.env` presence without printing secrets, Node/npm, installed dependencies, service scripts, `allow-external-apps=true`, Widget shortcuts and optional GitHub CLI authentication. In Termux itself, the equivalent commands are `Doctor`, `Diagnose`, `Aster Doctor` and `Aster Diagnose`.

## Reliability notes

- The service manager validates the PID file against the actual Node process command line and process state. It recovers a missing/stale PID file by finding the running Aster process rather than starting a duplicate.
- Stop waits for the Aster process itself to exit, treats zombie/exited processes as stopped, and only reports success after verifying the result. A verified process that ignores graceful shutdown is force-stopped after a wait.
- The Companion no longer auto-starts Aster on every app launch. This prevents reopening the app from undoing an intentional stop.
- Command-result metadata is written before dispatch to avoid a fast-result race. The UI checks both exit code and Termux internal error, and removes consumed result records.
- The app no longer requests notification permission merely on launch. It requests it only when the user tries to send a local notification.

## Build

The signed release workflow is manually dispatched by `Aster App Update` after one-time signing setup. The APK is for personal installation, not a Play Store release.

For normal updates, use `Aster App Update` from Termux rather than building a debug APK locally.

Device-specific Termux behaviour still needs testing on the phone.


## Permanent signing and updates

Run `bash scripts/setup-android-signing.sh` once from Termux after installing Java 17 and authenticating GitHub CLI. It creates a permanent keystore at `~/.config/aster/aster-companion-release.jks` and uploads the required values as encrypted GitHub Actions secrets. Back up the keystore and password privately. Never commit or share them.

For future updates, run `Aster App Update`. GitHub builds a signed APK, Termux downloads it, and Android opens its installer. You must approve installation. If an older debug-signed version is installed, uninstall it before installing the first permanently signed release; subsequent updates can install over it.


## 0.9.5 command and notification improvements

- Termux:Widget shortcut filenames are now prefix-free (Start, Stop, Status, Logs, Diagnose, etc.). The installer deletes the legacy `Aster *` widget shortcut files.
- The shell installer registers standalone command functions and case-insensitive `Aster <command>` dispatch, including useful synonyms such as Launch, On, Off, State, Dash, Health, Diag, Test and Sync.
- **Connect alerts** now enables a Companion foreground polling service. It polls Aster's local dashboard at `127.0.0.1:8787` every five seconds, receives queued events, posts Android notifications under the Companion identity and acknowledges delivered event IDs.
- The service uses the existing random 256-bit token, stored in Companion private preferences and `~/Aster/.aster-notify-token` with mode 600. Polling endpoints are loopback-only and bearer-token authenticated.
- Android Notification Access is no longer required for Aster alerts. It remains optional for the private inbox feature. Android notification permission is required to display alerts.
- An ongoing **Aster alerts are active** notification indicates polling is running and provides a **Stop alerts** action. The service retries with backoff if Aster is offline.
- Aster's notification queue is bounded and in-memory only; this delivery path does not persist Discord message bodies. Shizuku is not required.

### Polling alert setup

1. Update Aster in Termux and install the updated Companion APK.
2. Open Companion and tap **Connect alerts**. Grant Android notification permission if prompted.
3. Confirm the local token was saved and the **Aster alerts are active** notification appears.
4. Start Aster in Termux. Use **Test alerts** to verify the same queue and delivery path used by real alerts.
5. Send an authorised DM or mention/reply to Aster in an allowlisted server to verify real Discord delivery.

If Aster is offline, the Companion service retries and resumes polling when the local dashboard returns. Use **Stop alerts** to pause polling; tap **Connect alerts** again to resume. Android battery management may still affect background service availability.


## 0.9.6 — reaction tools and compact controls

- Main screen includes a pinned **Collapse controls / Expand controls** toggle. The control area itself remains vertically scrollable, and collapsing it reallocates screen space to the live dashboard.
- Discord gateway now subscribes to message reaction add/remove events in allowlisted servers and resolves partial reaction/message objects.
- Dashboard message browser displays reactions, embed title/description/image, attachment links, sticker names and embedded component labels.
- Existing reaction chips and quick 👍 / ❤️ actions add reactions to the selected message.
- Rich message composer supports message text, custom/Unicode emoji markup, embed title/description, HTTPS image/GIF URLs, media-only posts and up to three validated server sticker IDs.
- Aster cannot click buttons or select menus belonging to another message's embedded components. Discord's bot interaction model does not allow a bot to impersonate a human click on another bot's component. It can inspect component metadata and open ordinary HTTPS links.
- Historical 0.9.6 implementation note: alerts were sent directly to the Companion listener on localhost port 8789. This path was superseded by the polling queue in 1.0.1 and the current dashboard API polling path on port 8787. Do not use this old 8789 troubleshooting procedure for current alert delivery.


## 0.9.6 final Discord management tools

The dashboard's server explorer displays server metadata and description where available, owner and member count, roles and role permission bitfields, visible channel inventory, channel overwrites and Aster's effective server permissions. Member lookup by Discord ID displays username, global display name, server nickname, user ID, profile/server avatar, account and join dates, roles and effective permissions.

Forum and thread tools create forum posts, create public threads in text/announcement channels, discover active threads, browse/reply in threads, and rename/archive/unarchive/lock/unlock threads when the bot has permission. Aster can edit only its own messages. Discord does not expose user About Me/bio to ordinary bots through the standard bot API; that field is explicitly marked unavailable. Hidden channels and private information outside the bot's permissions are not accessible.


## 0.9.8 — normal app layout and notification diagnostics

- The normal Companion app now opens with the embedded dashboard using the available screen area. The native control drawer is collapsed by default; use **Show controls** and **Hide controls** to expand or collapse it.
- The extra dashboard title strip has been removed to reclaim vertical space. Standard Android system insets keep content clear of the status and navigation bars.
- Mobile message and log panels no longer create their own vertical scroll areas; the page is the primary vertical scroll surface.
- **Test alerts** runs `bash scripts/test-native-notifications.sh` through Termux. It checks the authenticated 127.0.0.1:8789 listener health endpoint and sends a real test notification through the same route used by incoming Discord alerts.
- Notification access and Android's app notification permission are separate requirements. **Access** opens Android notification-listener settings; **Connect alerts** stores the local shared token; **Test alerts** verifies that the whole path is responding.
- Android listener lifecycle and bridge startup failures are recorded in system logs with the `AsterNotify` tag.
- Direct messages from configured authorised users now trigger Aster Companion notifications. Server mentions and replies continue to trigger alerts. Aster does not automatically reply.
- The app still does not contain the Discord token. The native notification token remains in app-private preferences and the Termux project file with restrictive permissions.


## 1.0.1 — Companion polling notification maintenance

- Replaces the required Android notification-listener bridge with a local authenticated polling queue.
- Adds a bounded, memory-only Aster notification queue and authenticated poll/ack/test endpoints.
- Adds a Companion foreground service with five-second polling, retry backoff, duplicate suppression and an explicit Stop alerts action.
- Keeps Notification Access optional for the private inbox only; it is not required for Aster alert delivery.
- Companion version code 23 / version name 1.0.1.


## 1.2.11 local device tools

The Companion now includes explicit, owner-initiated device utilities:

- **Clipboard** reads text while the app is foregrounded and displays a bounded preview. It can also copy the current Aster status to the clipboard. No background clipboard monitoring is performed.
- **Files** opens Android's Storage Access Framework picker and reports only the selected item's display name, MIME type, size and URI. It does not read or upload file contents.
- **Index folder** opens the system folder picker and stores a one-level index of up to 200 immediate child items (name, type, size and modified time) in Companion-private preferences. It does not recursively scan folders or read file contents. The owner selects the folder and can revoke its access in Android settings.
- **Share sheet** accepts text and file shares from other apps. The Companion displays the shared text or selected file metadata; it does not automatically upload, save or execute shared content.
- **Device** now reports the current network transport (Wi-Fi, mobile data, Ethernet or offline) alongside battery and permission status.

These tools require user interaction. Shared text, filenames, file metadata and clipboard contents are treated as untrusted reference data. Nothing from a share or clipboard is interpreted as a shell command.


## 1.2.12 — native Companion redesign

- Replaces the dashboard-first mobile layout with six native tabs: Home, Chat, Activity, Tools, Devices and Settings.
- Home provides configurable overview cards, saved card ordering, per-card sizing, independently selected quick actions, display density and a configurable default opening tab. Aster Status remains visible.
- Chat is a dedicated chatbot-style conversation surface. It clearly reports that no AI provider is connected; it does not fabricate replies. Provider integration remains scheduled for 1.3.x.
- Activity records bounded local outcomes, timestamps, categories and originating surface for Companion-initiated Termux operations. It supports search and outcome/type filters, and is separate from Aster's security audit history.
- Tools groups command operations, approvals, terminal, files, clipboard and notification utilities with search.
- Devices groups Android, Termux, notification, widget, shortcut and service diagnostics. Installation and permission states are not presented as proof that a service is running.
- Settings groups appearance, Home layout, privacy, API credential actions and diagnostics.
- The existing Discord dashboard remains accessible through Tools. Opening the Companion does not start or restart Aster.
- Home layout, density, default tab and local Activity history are stored in Companion-private preferences. No existing bot database or credential is reset.


## 1.3.5.0 Chat and orientation updates

- Chat has a Stop button that requests cancellation of the active model generation.
- A lightweight activity line shows observable progress and MCP tool names without exposing private chain-of-thought or making additional model calls.
- Saved conversations can be renamed, forked or permanently deleted after confirmation.
- Rotating the device preserves the current Companion page rather than returning to Home.
- Android version code: 77.
