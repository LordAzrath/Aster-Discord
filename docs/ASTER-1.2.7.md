# Aster 1.2.7 — Stability and Maintenance

Aster 1.2.7 is a maintenance-only release for Android/Termux and Windows.

## Changes

- JavaScript syntax checks discover files recursively across `src`, `public`, `scripts` and `test`, so newly introduced modules are not silently omitted from the checker.
- Unhandled promise rejections are treated as fatal runtime errors. Aster logs the failure, publishes a critical activity event, closes its local services and SQLite connection, destroys the Discord client, and exits with a non-zero status.
- Shutdown cleanup is best-effort per subsystem. One close failure does not prevent cleanup of the remaining subsystems. Normal shutdown no longer calls immediate `process.exit()`, allowing pending output and close operations to complete.
- Access-control settings now fail closed when the JSON file is malformed or unreadable; Aster no longer silently falls back to environment allowlists in that case.
- Clearing the activity feed also clears stale event-deduplication and notification rate-limit state, so a new event with the same ID can be delivered after a clear.
- The Android Companion updater retrieves failed-job metadata. It distinguishes jobs that never received a GitHub runner and executed no steps from jobs that began and failed during build steps. A failed run never downloads or replaces the existing APK.
- Package and Android Companion metadata are aligned at 1.2.7; Android version code 40.

## Validation

- The existing Node test suite is extended with regression checks for recursive syntax discovery, fatal async-error shutdown, Companion build diagnostics, access-control fail-closed behavior, event-queue clearing, local file deletion preservation during updates, and release metadata consistency.
- The normal CI workflows remain responsible for full Node tests, dependency audit, Android debug/release builds and Windows package validation.
- GitHub runner provisioning is an external dependency. A failed job with no assigned runner and no executed steps is not evidence that source compilation or tests failed; it must be retried and separately validated.

## Boundaries

No AI provider is registered or activated. No model calls, paid services, paid fallback, cloud sync, or autonomous Discord administration are added. Memory remains local SQLite and existing owner-approval boundaries remain in force.
