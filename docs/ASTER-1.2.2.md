# Aster 1.2.2 — identity and autonomy

## Release intent

1.2.2 establishes Aster's stable identity, bounded activity modes and server-specific adaptation. It builds on the 1.2.0 agent foundations and 1.2.1 runtime integration. Android/Termux remains primary; Windows remains supported.

## Identity layers

- Protected Core identity defines Aster's enduring purpose, character and operating principles.
- Activity modes (balanced, focused, creative and quiet) adjust communication style without changing authority or security.
- Task guidance provides bounded modes for support, research and roleplay.
- Server profiles can add a local purpose and communication style for one guild. Profiles are keyed by guild ID and never flow into another server.
- Only the configured creator can change server identity profiles. Only an authenticated configured owner can change the activity mode.
- Server text is treated as contextual reference, not as a replacement for protected Core rules.

## Autonomy and authority

The existing autonomy policy remains the enforcement foundation:
- Reversible, low-impact actions may be autonomous only where explicitly classified.
- High-impact server structure, permission, destructive Memory and restore operations require owner authority or exact scoped consent.
- Protected identity, purpose, authority and runtime-security changes remain creator-only.
- Unknown actions fail closed.
- Policy approval never replaces execution-time target, scope, filesystem and Discord permission checks.

## Proactive behaviour foundations

This release does not start background jobs or send unsolicited messages. It establishes the identity/task-mode contract needed for future opt-in reminders and scheduled summaries. Any future scheduler must be disabled by default, owner-configured, scope-bound, inspectable and cancellable.

## Boundaries

- No provider adapters, model calls, paid services, billing or paid fallback.
- No AI-driven personality inference or automatic identity changes.
- No autonomous social participation or unsolicited Discord replies.
- No server profile may override Core identity, authority, privacy or security.
- No cloud sync or external storage.
- No changes to authoritative Memory formats.

## Validation

CI must cover identity stability, owner/creator gating, activity modes, guild isolation, untrusted profile handling, existing autonomy policy, Node tests/audit and Android/Windows builds. Device-side testing remains required after release.
