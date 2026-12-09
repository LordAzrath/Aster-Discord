# Aster 1.2.1 — agent runtime integration

## Release intent

1.2.1 connects the provider-neutral foundations from 1.2.0 to Aster's running application and introduces the first private Companion conversation surface. Android/Termux remains primary; Windows remains supported. The release remains £0 and does not register or call an external AI provider.

## Agent lifecycle

- The application constructs one context assembler, agent runtime and bounded conversation store during startup.
- Addressed Discord messages from allowlisted servers, plus authorised direct messages, are placed into a per-user/per-channel/per-server working session.
- The runtime prepares a scoped context package for those messages. It does not send a Discord reply while no provider is configured.
- Companion chat uses the same runtime and context assembly path.
- Runtime status is exposed through the local dashboard and REST API.
- Context is bounded by a total budget that accounts for serialized metadata as well as message text. Missing or mismatched guild/channel provenance is rejected rather than treated as implicitly in-scope.

## Private Companion chat

The existing local dashboard, including the Android Companion WebView, now includes an owner-only private chat panel.

- Uses the dashboard's per-run bearer session and loopback-only server.
- Requires a configured owner who is also in the authorised user list.
- Supports sending messages, viewing the current session and clearing it.
- Chat history is in-memory only, bounded to 16 messages per session and 100 sessions, with a six-hour inactivity expiry.
- History is cleared when Aster stops. It is not written into Memory or the Discord Historian.
- The REST API also exposes Companion-authenticated agent status and chat endpoints.

Until a provider is deliberately integrated and activated, messages receive an explicit disabled status. No model call, external request or paid fallback occurs.

## Persistent approval queue

The approval broker now stores pending proposals and a bounded audit trail in the private local data/approval-state.json file.

- Pending proposals survive ordinary Aster restarts and remain subject to their original expiry.
- The queue is written atomically and rejects a symlinked state file.
- Only still-pending, validated proposals are restored.
- An action that was executing when Aster stopped is marked interrupted and is never automatically replayed. This avoids duplicate Discord mutations when the result of an interrupted request is uncertain.
- Completed, failed, rejected and expired proposals remain represented in the audit history, not as executable pending actions.
- Existing Companion approval and exact secondary confirmation for deleting Aster's own message remain in force.

## Authority hardening

Creator-only Core, authority, purpose and runtime-security changes cannot be delegated by a generic stored consent record. A configured creator identity is required. Owner-level consent remains separate for the action classes defined by the autonomy policy.

## Deliberately deferred

- Live provider adapters, model calls and AI-generated responses.
- AI extraction of facts into durable Memory, automatic relationship inference or personality development.
- Automatic execution of general tools or autonomous server administration.
- Persistent Companion chat transcripts and cloud synchronisation.
- Native Windows chat UI; the authenticated local API is available for the Windows Companion integration to consume in a later pass.

## Validation completed

- **136/136 Node tests passed**, with zero failures, skips or cancellations.
- Production dependency audit: **0 vulnerabilities**.
- JavaScript syntax and repository checks passed.
- Android debug APK build passed.
- Windows PowerShell syntax checks, desktop Companion build and portable x64 package assembly passed.
- No live provider calls, external model requests or paid services were used.

The Windows Companion currently uses the authenticated local API for status and approval workflows; the private chat panel is available in the local dashboard/Android Companion WebView. A native Windows chat panel, automatic AI Memory extraction, general tool execution and AI-initiated conversations remain later-release work. These are intentionally not represented as completed in 1.2.1.
