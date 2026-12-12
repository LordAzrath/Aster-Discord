# Aster 1.3.3.12 — Autonomy, interface parity and capacity

## Autonomous activity
- Passive activity is event-driven. Discord events are batched instead of each event triggering an independent follow-up.
- Aster must return a structured decision to either send one useful Companion message or wait.
- The model chooses its next decision interval between 3 and 30 minutes. Waiting is a normal outcome.
- Repetitive speculation, approval-loop narration and messages generated merely to prove activity are explicitly discouraged.
- Malformed or unstructured decisions fail closed: no Companion message is sent, and a safe 15-minute retry is scheduled.
- The first passive decision after Discord connects occurs after a short startup delay. The recurring fixed five-minute interval has been removed.
- Autonomous Discord actions remain subject to the existing live permission checks, allowlists and owner-approval rules. The scheduler cannot bypass them.
- Explicit owner requests to initiate conversation, send unsolicited messages or continue a topic remain valid. This passive-activity policy does not cancel an explicitly scheduled task.

## Interface parity
- The browser dashboard already exposed both `aster.log` and `companion-maintenance.log`.
- The Companion Logs command now displays both files and redacts Discord tokens, OpenRouter API keys and bearer credentials.
- A direct runtime-and-maintenance Logs action is available from the Companion Activity page.
- Existing Tools and Quick Actions entries remain available.

## Request ceilings
- Local model request ledger: **500 per rolling 60-second window**, **10,000 per UTC day**.
- Authenticated Companion API: **500 requests per rolling 60-second window**, **10,000 per UTC day**, per authenticated client across reads and writes.
- Existing configuration values corresponding to the previous defaults (60/minute and 1,000/day) are upgraded to the new defaults. Explicit non-default custom values remain respected, within the new ceilings.
- These are local ceilings, not upstream entitlements. OpenRouter's account-side free-tier quotas and Discord's own rate limits remain independent and may be lower.
- Architect 2's paid-model spend limits remain unchanged: **$1/day**, **$10/month**, **$0.50/request** by default. Paid model use remains explicitly gated and disabled by default.

## Compatibility and data safety
- Node package: **1.3.3.12**
- Android Companion baseline: **1.3.3.12**, versionCode **70** (superseded by Android hotfix **1.3.3.13**, versionCode **71**)
- Windows Companion: **1.3.3.12**
- No data-destructive migration is introduced. Existing Memory, conversation archives, credentials, access-control settings and Companion preferences are preserved.
- The API rate limiter uses in-process counters and resets when the Aster process restarts; model request accounting remains in the existing persistent SQLite usage ledger.

## Validation
Automated checks must cover:
- 500 model reservations per rolling minute and rejection of request 501.
- 10,000 daily model reservations and rejection of request 10,001.
- Legacy default upgrades and custom configuration bounds.
- 500 authenticated API requests per rolling minute and rejection of request 501.
- API daily quota behavior.
- Passive activity event batching, strict structured-decision parsing, no-action handling, variable next-check scheduling and fail-closed behavior.
- Logs output includes both log files and redacts credentials.
- Android and Windows release builds, plus existing regression tests.

## Install
1. Termux: run `Update`, then `Restart`.
2. Companion: run `Update App` and install the signed **1.3.3.12** APK over the existing installation.
3. Do not uninstall Companion or clear app storage. Existing `.env`, Memory, conversations, credentials and preferences must remain intact.
4. Windows users should install the matching 1.3.3.12 package.
