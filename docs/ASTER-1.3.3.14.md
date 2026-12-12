# Aster 1.3.3.14 — reliability and autonomy repairs

## Companion delivery

- Open Android conversations now refresh every three seconds while visible.
- New assistant messages are stored as pending until the authenticated Companion transcript is fetched.
- Transcript fetch acknowledges pending assistant messages as delivered.
- Polling compares a bounded recent-message signature so unchanged conversations are not repeatedly redrawn.
- A stale callback cannot overwrite a different conversation selected by the owner.

## Autonomous conversations

- Passive decisions receive recent snippets from multiple existing Companion conversations.
- The model can select a listed conversation by exact session ID.
- Unknown or malformed session IDs safely fall back to the default/latest session.
- Autonomous and continuation messages remain pending until Companion retrieves their transcript.

## Agent Tasks

- Added a background executor for queued and running tasks.
- Executes one planned step per cycle, follows dependencies, records checkpoints and completes the task only after all steps are completed.
- Does not replay interrupted steps after process restart; uncertain work remains for explicit owner review.
- Uses the normal model runtime and Aster tool permissions; high-impact Discord actions still require owner approval.
- Added task creation controls to the Android Tasks tab and corrected owner-only collection endpoint scope.
- Paused tasks no longer count as active execution. An explicitly approved paused task can resume if it has no uncertain in-flight step.

## Provider quotas

- The local usage ledger now honours the documented local ceiling of 10,000 requests/day and 500 requests/minute.
- OpenRouter 429 responses stop model fallback cycling and trigger a temporary retry backoff.
- Local ceilings do not override OpenRouter account-level limits, model availability, Discord API limits or provider outages.

## Release versions

- Node package: 1.3.3.14
- Android Companion: 1.3.3.14, versionCode 72
- Windows Companion: 1.3.3.14

## Verification

The PR checks must pass before this release is considered verified. CI does not replace live testing on the user's Android device, their OpenRouter account, or their Discord server.
