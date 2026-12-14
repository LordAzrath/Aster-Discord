# Aster 1.3.6.2 — social awareness, server inspection and personality

Coordinated release: Node runtime **1.3.6.2**, Android Companion **1.3.6.2** (version code **80**) and Windows Companion **1.3.6.2**.

## Social awareness

- Added a bounded in-memory cache for member presence/activity metadata and short-lived typing indicators.
- Typing signals expire after ten seconds and contain no message content. Presence/activity entries expire after one hour by default; member-leave events remove departed members immediately and are never persisted to Memory.
- Added the optional privileged `GuildPresences` Gateway intent, controlled by `DISCORD_PRESENCE_INTENT=true`. Enable Presence Intent in the Discord Developer Portal before enabling the environment flag. Aster continues to start without this privileged intent.
- Added the `aster_get_social_awareness` MCP tool and a loopback API endpoint. Results explicitly identify themselves as a partial cache, not a complete member directory.

## Server inspection

- Added `aster_list_server_invites`, requiring Manage Server permission.
- Added `aster_list_server_webhooks`, requiring Manage Webhooks permission.
- Webhook tokens and other secrets are never returned. Both tools are read-only, restricted to allowlisted servers and return bounded metadata.

- Added owner-approved channel and role ordering, with position validation and a guard that prevents moving roles to or above Aster's highest role.

## Personality

- Strengthened Aster's protected identity instructions with a consistent conversational temperament, natural casual conversation, considered opinions, polite disagreement, continuity across Discord and Companion Chat, and restrained contextual humour.
- Added the owner-selectable `personable` activity mode.
- Personality never implies consciousness or human experiences and never overrides authority, privacy, safety or Discord permission checks.

## Maintenance and compatibility

- Added tests for social-awareness expiry, identifier validation, output bounds and privacy minimisation.
- Extended MCP integration tests to verify the new server-inspection tools and their API routes.
- Kept the existing provider, model profile, external-processing consent, request quotas, approval boundaries and release signing pipeline unchanged.
- Android version code advanced from 79 to 80; Node, Android and Windows metadata are aligned at 1.3.6.2.
