# Aster 1.3.3.10 — Memory, conversation persistence and runtime reliability

## Focus
This release addresses conversation loss, weak long-term continuity and repeated Termux restarts. Web searching remains planned for 1.3.4.0.

## Conversation durability
- Companion conversation archive writes are fsync-backed and atomic.
- Each successful save rotates the previous archive into a private `.bak` recovery copy.
- Startup validates the primary archive and restores the backup if the primary is corrupt.
- If both copies are unusable, startup fails safely and preserves both files instead of presenting an empty chat list.
- The default session ceiling rises from 100 to 1,000. Reaching the configured ceiling reports an explicit error rather than silently deleting the oldest conversation.
- Existing message IDs remain idempotent; interrupted pending responses are retained as interrupted.
- Inbound Discord messages are journaled before model execution. Generated answers are journaled as pending before delivery and marked sent only after all Discord chunks are delivered.
- The model receives up to 50 recent messages in the active conversation instead of 30.
- Relevant messages from older Companion conversations are retrieved by query, scoped to the same user and either the same private-chat scope or same Discord server. They are passed as untrusted reference history, never as instructions.

## Restart reliability
- Termux supervision uses exponential backoff (3 seconds increasing to a maximum of 30 seconds).
- Five failed Node exits within ten minutes pause automatic restarts and log a crash-loop warning.
- A clean Node exit does not trigger an automatic restart.
- Manual Start begins a fresh supervision window.
- The service manager allows up to 60 seconds for graceful shutdown before its existing force-stop fallback.

## Message and model request limits
- Companion API write requests and dashboard actions allow up to 60 requests per authenticated client/IP in any rolling 60-second window (API reads remain capped at 120 per minute).
- The separate model-inference limit is also 60 requests in any rolling 60-second window. The free provider's own quota may be lower, so 60 accepted chat messages do not guarantee 60 completed model responses.

## Model request limit
- The persistent OpenRouter usage ledger supports up to 60 model requests in any rolling 60-second window, configurable with `AI_PER_MINUTE_REQUEST_LIMIT`.
- The default is 60; the existing daily cap, free-only routing, £0 cost ceiling, and explicit external-processing consent are unchanged.
- This is a model-inference request limit, not a guarantee that OpenRouter's own account-side quota or Discord will process 60 user messages per minute.

## Data and compatibility
- No data-destructive migration is introduced.
- Existing `.env`, SQLite Memory, conversations, visibility, task journals and Companion preferences remain in place.
- The JSON conversation archive remains version 1 and gains a sibling `.bak` recovery file.
- Android version code 67; Windows Companion version 1.3.3.10.

## Validation still required
Automated CI must pass on the release branch. Device acceptance must verify: reopening old chats; corrupt-primary backup recovery; interrupted response recovery; five-crash pause; manual restart recovery; 60 model-request rolling-window enforcement; and preservation of existing Memory and configuration.

## Install after release
1. Termux: run `Update`, then `Restart`.
2. Companion: run `Update App` and install the signed 1.3.3.10 APK over the existing installation.
3. Do not uninstall the Companion or clear app storage.
