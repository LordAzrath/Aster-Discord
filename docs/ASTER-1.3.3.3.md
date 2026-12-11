# Aster 1.3.3.3

## Companion chat

- Apply the Android IME bottom inset to the edge-to-edge Companion root so the chat viewport contracts and keeps the composer above the on-screen keyboard.
- Preserve the navigation-bar inset when the keyboard is closed.

## Discord agent activation and execution

- Fixed the Discord message author-ID guard. Its escaped digit matcher previously prevented the Discord event handler from entering the agent runtime, so mentions and replies could be recorded as activity without producing an Aster response.
- Expanded bounded orchestration to 16 tool calls over up to 8 model rounds, allowing longer multi-action requests to complete in one turn while retaining hard limits.
- Clarified that routine sends, replies, reactions, threads and edits/deletions of Aster-authored messages execute directly after current allowlist, target and Discord permission checks. High-impact moderation, structural and access-control changes still require owner approval.
- Tightened user-facing guidance: complete the requested work, avoid step-by-step narration, and do not expose internal tool names, MCP details, schemas or implementation code unless asked.

## Compatibility

- Node package: 1.3.3.3
- Android Companion: 1.3.3.3 (version code 58)
- Windows Companion: 1.3.3.3

## Verification notes

- Added regression coverage for Discord event activation and bounded multi-action orchestration.
- Android keyboard behaviour still needs a device check across the user's keyboard and navigation mode. A build passing cannot fully reproduce vendor-specific IME behaviour.
- Routine Discord writes are not exempt from Discord permission checks or the configured server allowlist. Owner approval remains required for high-impact operations.
