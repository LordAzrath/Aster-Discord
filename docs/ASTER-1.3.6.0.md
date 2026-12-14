# Aster 1.3.6.0 — autonomous execution and Chat navigation

Coordinated release: Node runtime **1.3.6.0**, Android Companion **1.3.6.0** (version code **78**) and Windows Companion **1.3.6.0**.

## Chat navigation

- Android and Windows Chat display a **↓ Latest** button only while the transcript is scrolled away from the newest message.
- Selecting the control smoothly returns the transcript to the bottom.
- Incoming messages continue to preserve the user's reading position when they are browsing older messages; the control appears so the newest activity remains one tap away.

## Autonomous activity

- Passive autonomy can now complete permitted actions through Aster's discovered tool catalogue, not just produce a Companion-only message or wait.
- Routine Discord actions continue through the existing live allowlist, target, permission and application-service checks. Aster does not ask the owner to re-confirm routine actions that already pass those checks.
- Actions that require owner authority create their normal approval proposal. Aster notifies the owner and records a Companion update describing what is waiting.
- Autonomous Companion updates are marked delivered when committed to the local conversation journal, rather than remaining in a transport-pending state until the app next polls.
- The autonomous loop remains bounded by its existing cooldown, model availability, provider quotas and explicit external-processing consent.
- If Discord, the selected model route or external-processing consent is unavailable, Aster sends a one-time notification explaining what is blocking autonomy instead of silently appearing idle.

## Autonomous task continuation

- Tool results now preserve exact pending approval IDs for task execution.
- Tasks waiting for multiple approvals remain paused until every linked approval is resolved.
- When the final linked approval is granted, Aster automatically resumes the task from its saved checkpoint and continues the remaining steps.
- Aster publishes an owner notification when a task reaches an approval checkpoint.
- If the owner rejects a linked approval, the task is paused, sibling proposals for that step are cancelled where possible, and a notification explains why execution stopped.
- If a model reports an approval request but Aster cannot verify its request ID, the task fails visibly with an explanation instead of remaining in an unresolvable pending state.
- Queued tasks blocked because the model runtime is unavailable produce a one-time notification explaining the missing prerequisite; they remain queued and are picked up when the runtime becomes ready.
- On upgrade, legacy tasks waiting for approval without a stored approval ID are marked failed with an explanation rather than being left in a state that cannot automatically resume.

## Authority and safety

- High-impact moderation and structural Discord changes remain owner-approved.
- Code workspace mutations and execution remain owner-approved.
- Protected Core identity/security instructions, allowlists, live permission checks, external-processing consent, model/provider settings and request budgets remain enforced.
- No arbitrary shell, unrestricted filesystem or hidden elevated execution capability is added.
- Autonomous operation still requires an enabled, ready model route and the owner's explicit consent to external model processing when the selected provider sends data externally. No paid provider fallback is enabled by this release.

## Validation gates

- Node regression tests cover approval-reference extraction, automatic task continuation and task notifications.
- Android contract tests cover the conditional latest-message control and version metadata.
- Windows contract tests cover the equivalent conditional latest-message control.
- Release CI must pass Node tests, Android debug/release APK builds, Windows PowerShell checks, Windows desktop build and portable package assembly.
