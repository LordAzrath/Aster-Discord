# Aster 1.3.3.8 — Autonomous Companion operation

## Highlights

- Aster can initiate a Companion conversation during idle periods instead of only replying to incoming messages.
- Passive Companion activity starts shortly after Discord becomes ready, then checks for a worthwhile greeting, check-in, follow-up or new topic every five minutes.
- Explicit timed requests such as "ramble about cheese for the next few minutes" create a durable continuation task. The first follow-up is generated immediately; subsequent messages are generated at roughly 30-second intervals until the requested duration expires.
- Timed tasks understand numeric durations and common phrases such as "a few minutes", "several minutes" and "a couple of minutes". Each task is capped at 30 minutes and 60 follow-up messages. A newer timed request in the same conversation replaces its previous task.
- Autonomous messages are appended to the same saved Companion conversation and publish notification events for the existing Companion polling service.
- Passive activity and timed continuations route to the Companion model role rather than defaulting to Flash.

## Release versions

- Node / Termux: 1.3.3.8
- Android Companion: 1.3.3.8, versionCode 65
- Windows Companion: 1.3.3.8

## Operation and limits

- Routine actions allowed by current Discord allowlists and live permissions do not require per-action owner approval.
- The existing explicit external-processing setting and API key remain required for external model calls. This is a one-time application-level privacy setting, not a repeated prompt for each message or action.
- Provider free-tier quotas, Android background execution policies, Discord permissions and network availability still apply.
- Autonomous activity avoids repeated or disruptive messages; it can choose not to send when there is no useful reason.
- Multi-minute continuation persists its schedule locally and can resume after an Aster process restart while the requested time window remains active.

## Install

1. In Termux, run `Update`, then `Restart`.
2. Install the signed Android Companion 1.3.3.8 APK over the existing app when available.
3. Do not uninstall Companion or clear its storage. Existing conversations, Memory and `.env` credentials are preserved.

## Acceptance tests

- Ask Aster to "Ramble about cheese for the next few minutes" and confirm an immediate follow-up followed by additional messages at approximately 30-second intervals.
- Leave the chat or switch tabs while it is running; return and confirm the messages remain in the same conversation.
- Confirm Companion notifications arrive while the app is backgrounded.
- Leave Aster idle and confirm it can initiate a greeting or useful topic without an incoming message.
