# Aster 1.3.3.4

## Coordinated versions

- Node package: 1.3.3.4
- Android Companion: 1.3.3.4 (version code 59)
- Windows Companion: 1.3.3.4

## Autonomous activity

- Aster runs a passive activity check every 30 minutes and may also run one when new unaddressed messages arrive in an allowlisted Discord server.
- A global cooldown and in-flight guard prevent overlapping checks and excessive activity.
- The agent can inspect allowlisted Discord servers and choose channels in which it has the required Discord permissions. Routine messages and conversation starts use the existing direct-send policy; bans, extended timeouts, and structural or access-control changes remain approval-gated.
- Aster can append a useful unsolicited follow-up to the latest existing Companion conversation. The message is stored in the local conversation archive and appears when the Companion reloads that conversation.
- The model must return `[[NO_ACTION]]` when there is no useful reason to speak. The passive loop is not intended to spam, mass-mention, impersonate people, or disclose private information.
- Passive activity requires the AI runtime to be ready and explicit external-processing consent. It uses the configured free-only model routing and remains subject to provider quotas.
- Activity is scoped to allowlisted Discord servers and channels the bot can access; it cannot bypass Discord permissions or send into servers where Aster is not installed.

## Companion chat reliability

- Companion chat accepts messages up to 48,000 characters. Oversized requests are rejected with HTTP 413 rather than silently clipped.
- The local API accepts request bodies up to 128 KB.
- Android and Windows Companion requests allow up to five minutes for a response.
- Conversation persistence retains the full 48,000-character message.
- Android composer enforces the limit and keeps the keyboard-aware layout; Windows enforces the same message limit.
- Android chat navigation uses a full-height, theme-aware Chats drawer with search and recency groups.

## Agent orchestration

- Maximum tool calls per response increased to 48 across up to 16 model rounds.
- Runtime output allowance increased to 30,000 characters.
- Routine message sends, replies, reactions, thread creation, and edits/deletions of Aster-authored messages remain direct after allowlist and live permission checks. High-impact actions retain owner approval.

## Validation still required

- GitHub Actions must pass for the Node checks, Android APK, and Windows Companion.
- Device testing is still required to verify keyboard behavior on the target Android build and to exercise long-running provider responses.
- Live Discord testing is required to verify autonomous posting in each intended allowlisted server. Passive activity depends on the configured free-model provider and may choose no action when there is no useful reason to speak.
