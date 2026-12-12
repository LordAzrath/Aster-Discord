# Aster 1.3.3.7 — runtime resilience and conversation continuity

## Included
- Termux starts Aster under a supervisor that restarts the Node child after an unexpected exit. Intentional Stop and Restart terminate the supervisor cleanly.
- Companion conversations can be renamed or continued in a new conversation. Continuing forks a copy of the existing transcript and preserves the original.
- Repeated requests using the same session/message ID share one active generation to avoid duplicate model runs after client retries.
- The chat page polls an outstanding message after the conversation is reopened and refreshes the transcript when processing completes.
- Requests to ramble, riff on a subject, keep someone company or initiate a conversation are routed to Companion.
- Node package, Android and Windows Companion are version 1.3.3.7; Android versionCode 64.

## Limitations and safety
- The supervisor recovers from Node process exits. It cannot restart Termux if Android force-stops the whole Termux process or kills the app; remove battery restrictions and permit background execution.
- Explicit owner permission to initiate or continue conversation is not spam. However, multi-minute autonomous follow-up delivery is not yet implemented as a durable scheduled job in this release. The role prompt and passive-policy distinction are updated, but a timed background task runner remains future work.
- No API keys, .env credentials, Memory database, existing conversations or local user data are changed by the update.
