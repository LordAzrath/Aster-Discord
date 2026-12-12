# Aster 1.3.4.2 — Code workspace and Companion Work centre

## Code workspace
- Added a dedicated persistent Code directory, separate from application source and Memory records.
- Added owner-authenticated APIs and AI tools to list/read files and propose create, edit, delete and run operations. Existing Companion credentials gain the required proposal scope automatically without token rotation.
- Every file mutation and execution is a durable, expiring owner-approval request. Proposals do not mutate or execute anything.
- Added filename/extension allowlists, flat-path confinement, symlink rejection, 256 KiB per-file limit, atomic writes and bounded execution output.
- JavaScript execution runs from an immutable read-only snapshot (2 MiB total workspace cap) and requires Node.js 25+ so the runtime can deny network, filesystem access outside that snapshot, environment access and child processes. It is time-limited and read-only. The Node permission model is not a hardened sandbox against deliberately malicious code; owners must inspect the exact file before approving.
- Python source can be stored and edited; execution remains disabled until an OS-level sandbox is available.

## Android Companion
- Combined Tasks and Approvals into the Work tab.
- Added a dedicated Code tab with file listing, viewing, editing, creation, deletion and owner-approved run requests.
- Code execution results are returned to the Companion after approval.
- Android version code is 74; package, Android and Windows metadata are aligned to 1.3.4.2.

## Preserved
- Existing conversations, Memory, credentials, tasks and approval history.
- The four existing AI roles. No fifth model or additional provider is required.
- All existing Discord approval and permission checks.

## Validation
Run `npm run check` and `npm test`. Build the Android debug APK with `gradle --no-daemon :app:assembleDebug` from `android-floating/`. Verify the release APK and Windows package through the matching GitHub Actions workflows.
