# Aster Companion App 0.3.0

The Android app is named **Aster Companion App**. It can start the local Discord bot in Termux and open the live dashboard as a draggable floating panel.

## Requirements

- Android 8.0 (API 26) or newer.
- Termux installed from a supported source, with the Aster repository cloned to `~/Aster`, dependencies installed, and `.env` configured locally.
- For one-tap startup, Termux 0.95+ with its RUN_COMMAND service.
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

This is a powerful Android permission: it lets this app execute its fixed Aster start command inside Termux. Do not grant it to apps you do not trust. Termux also requires `allow-external-apps=true`; both safeguards are intentional.

## Use

1. Open **Aster Companion App**.
2. Tap **Start Aster in Termux**. The app asks Termux to run `~/Aster/scripts/aster-service.sh start`.
3. Tap **Open floating dashboard** and grant Android's overlay permission if prompted.
4. The panel connects to the local dashboard at `http://localhost:8787`. Aster must be running for Discord data to appear.
5. Use **Open full dashboard** for the full-screen control centre.

The dashboard can show server membership, accessible channels, the latest 30 messages from a readable channel, live incoming activity, and send/reply controls. The owner access panel can authorise Discord user IDs and allow or block servers. Access changes are stored locally in `~/Aster/data/access-control.json` and apply immediately.

The app does not contain or request the Discord bot token. The token remains in Termux's local `.env` file. The app talks to Termux using its documented RUN_COMMAND interface and to Aster over localhost only.

## Build

A commit whose message contains `[build-apk]` runs the opt-in APK build job in the main checks workflow. The signed release workflow is manually dispatched by `Aster App Update` after one-time signing setup. The APK is for personal installation, not a Play Store release.

Build locally with Java 17, Android SDK 35, and Gradle 8.9:

```sh
cd android-floating
gradle :app:assembleDebug
```

The app's RUN_COMMAND integration requires the Android permission `com.termux.permission.RUN_COMMAND` and Termux's `allow-external-apps=true` setting. If either is missing, the app shows an error rather than pretending Aster started. Device-specific Termux and overlay behaviour still needs testing on the phone.


## Permanent signing and updates

Run `bash scripts/setup-android-signing.sh` once from Termux after installing Java 17 and authenticating GitHub CLI. It creates a permanent keystore at `~/.config/aster/aster-companion-release.jks` and uploads the required values as encrypted GitHub Actions secrets. Back up the keystore and password privately. Never commit or share them.

For future updates, run `Aster App Update`. GitHub builds a signed APK, Termux downloads it, and Android opens its installer. You must approve installation. If an older debug-signed version is installed, uninstall it before installing the first permanently signed release; subsequent updates can install over it.
