# Aster Companion App 0.9.3

The Android app is named **Aster Companion App**. It can start the local Discord bot in Termux and open the live dashboard as a draggable floating panel.

## Requirements

- Android 14 (API 34) or newer. The current build targets Android 15 (API 35) and is designed for Android 16; Android 17 / HyperOS 4 needs device testing.
- Termux installed from a supported source, with the Aster repository cloned to `~/Aster`, dependencies installed, and `.env` configured locally.
- For command execution and result callbacks, Termux 0.109+ with its RUN_COMMAND service.
- For the floating panel, Android's "Display over other apps" permission.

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
3. Open Android Settings → Apps → Termux → Permissions and grant **Display over other apps** if Android requires it to foreground the terminal session.
4. Install or update the Termux project using the README instructions.

This is a powerful Android permission: it lets this app execute commands inside Termux with Termux's permissions. Do not grant it to apps you do not trust. Termux also requires `allow-external-apps=true`; both safeguards are intentional. If you already installed the app but commands fail, run `cd ~/Aster && bash scripts/configure-termux-companion.sh` inside Termux, check the Android permission again, then tap **Diagnose** in the Companion.

## Use

1. Open **Aster Companion App**.
2. The app requests Aster startup through Termux RUN_COMMAND. It waits for the Termux result callback and shows stdout/stderr plus the exit code; it no longer treats an accepted service start as proof that the command executed.
3. Tap **Open floating dashboard** and grant Android's overlay permission if prompted.
4. The panel connects to the local dashboard at `http://localhost:8787`. Aster must be running for Discord data to appear.
5. Use **Open full dashboard** for the full-screen control centre.

The dashboard can show server membership, accessible channels, the latest 30 messages from a readable channel, live incoming activity, and send/reply controls. The owner access panel can authorise Discord user IDs and allow or block servers. Access changes are stored locally in `~/Aster/data/access-control.json` and apply immediately.

The app does not contain or request the Discord bot token. The token remains in Termux's local `.env` file. The app talks to Termux using its documented RUN_COMMAND interface and to Aster over localhost only.

## Termux command controls

The main screen includes **Start**, **Stop**, **Restart**, **Update**, **Check**, **Setup**, **Shortcuts**, **Logs**, **Diagnose**, and **APK update** controls. Each fixed command is allowlisted in the app and sent as a separate Termux background command. The Companion displays Termux's actual result bundle, including exit code and output. The **Terminal** tool remains available for commands explicitly entered by the device owner; interactive programs such as editors still need the Termux terminal.

The **Diagnose** command runs `scripts/aster-doctor.sh`. It checks the Aster folder, local `.env` presence without printing secrets, Node/npm, installed dependencies, service scripts, `allow-external-apps=true`, Widget shortcuts and optional GitHub CLI authentication. In Termux itself, the equivalent command is `Doctor` or `Aster Doctor`.

## Build

The signed release workflow is manually dispatched by `Aster App Update` after one-time signing setup. The APK is for personal installation, not a Play Store release.

For normal updates, use `Aster App Update` from Termux rather than building a debug APK locally.

The app's RUN_COMMAND integration requires the Android permission `com.termux.permission.RUN_COMMAND` and Termux's `allow-external-apps=true` setting. If either is missing, the app shows an error rather than pretending Aster started. Device-specific Termux and overlay behaviour still needs testing on the phone.


## Permanent signing and updates

Run `bash scripts/setup-android-signing.sh` once from Termux after installing Java 17 and authenticating GitHub CLI. It creates a permanent keystore at `~/.config/aster/aster-companion-release.jks` and uploads the required values as encrypted GitHub Actions secrets. Back up the keystore and password privately. Never commit or share them.

For future updates, run `Aster App Update`. GitHub builds a signed APK, Termux downloads it, and Android opens its installer. You must approve installation. If an older debug-signed version is installed, uninstall it before installing the first permanently signed release; subsequent updates can install over it.
