# Android Companion 1.3.3.13 — reliability hotfix

This is an Android-only hotfix for the 1.3.3.12 application. The Node project and Windows Companion remain at 1.3.3.12.

## Fixes

- Correct Settings navigation: changing the theme, brightness, density, default opening tab or restoring the layout now returns to Settings instead of incorrectly opening Agent Tasks.
- Correct the existing Companion API connection route: opening the API connection from Settings or another tool returns to Chat, not the Approvals page.
- Replace empty foreground ripple drawables on the remaining native command buttons with proper shaped ripple backgrounds, preventing the old grey rectangular press overlay.
- Make Connect alerts wait for Termux to confirm that the notification credential was saved before starting the Android polling foreground service.
- Clear the Android notification credential and stop polling if Termux setup fails or times out, rather than leaving a misleading active service with mismatched credentials.
- Give explicit feedback when Android notification permission is denied.
- Stop silently truncating API responses at 100,000 characters. Conversation lists and transcripts now have explicit bounded response sizes and longer archive-read timeouts, so larger saved conversations remain valid JSON instead of failing to load.
- Ignore late transcript responses after the user has switched to another chat, preventing stale loads from interfering with the active conversation.
- Add regression tests for Settings navigation, API connection routing, button ripple backgrounds, notification setup sequencing and large/stale conversation loads.

## Compatibility

- Android Companion: **1.3.3.13**, versionCode **71**.
- Node project: **1.3.3.12** (unchanged).
- Windows Companion: **1.3.3.12** (unchanged).
- Existing Android app data, saved API credentials, notification settings, chat transcripts, drafts, preferences and Home layout are preserved. Install over the existing app; do not uninstall or clear app storage.

## Validation

The Android signed APK build and the repository test suite must both pass before treating this hotfix as ready to install. The build compiles against Android API 35 and supports Android 8.0 (API 26) and newer. Device-specific validation on Android 16 / HyperOS is still required for final confirmation.
