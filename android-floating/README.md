# Aster Floating Dashboard (Android companion)

This optional Android app displays the existing local Aster web dashboard in a draggable always-on-top window.

## Requirements

- Android 8.0 (API 26) or newer.
- Aster must already be running in Termux, with its dashboard listening at localhost port 8787.
- The user must explicitly grant the app Android's "Display over other apps" permission.
- Notifications permission may be requested so Android can show the foreground-service notification while the overlay is active.

## Build

APK build trigger: a commit whose message contains `[build-apk]` runs the opt-in APK build job in the main checks workflow.

The GitHub Actions workflow at .github/workflows/android-floating.yml builds a debug APK and uploads it as the artifact named aster-floating-dashboard-debug. The artifact is available for 30 days.

The project can also be built with Java 17, Android SDK 35, and Gradle 8.9:

```sh
cd android-floating
gradle :app:assembleDebug
```

## Use

1. Start Aster in Termux.
2. Install the debug APK on the same phone.
3. Open "Aster Floating Dashboard".
4. Grant "Display over other apps" when Android asks.
5. Reopen the app and tap "Start floating dashboard".
6. Drag the top bar to reposition the panel. Use the arrow to open the full dashboard, or × to close the floating panel.

The app connects to http://localhost:8787 only. Its Android network security configuration permits cleartext traffic only for localhost, and the app has no access to the Discord bot token. It does not store or request the Discord bot token. It cannot start Aster; Termux remains responsible for the Discord Gateway process.

The overlay is started only by an explicit tap in the launcher app; it is not configured to auto-start at boot.

This is an early companion build. The APK build is intentionally a debug build signed with the Android debug key; it is for personal testing, not Play Store publication. Android manufacturer-specific overlay behaviour and WebView rendering still need device testing.
