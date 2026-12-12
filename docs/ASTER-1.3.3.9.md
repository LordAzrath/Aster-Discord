# Aster 1.3.3.9 — coordinated four-model architecture

**Release date:** 2026-12-12

## Summary

1.3.3.9 upgrades the four-role model architecture from primary routing with sequential failover into coordinated model execution. The Fallback model now has an active, on-demand coordination role. It is not kept continuously generating in the background.

## Four-model responsibilities

- **Flash — Muse Ember 1.1:** fast everyday conversation.
- **Specialist — Nemotron 3 Ultra:** complex reasoning, technical work, research and tool-heavy tasks.
- **Companion — Gemma 4 26B A4B:** roleplay, creative dialogue and nuanced conversation.
- **Fallback — Nemotron 3.5 Lightning:** coordinator, independent reviewer and emergency response fallback.

## Coordination flow

1. Every incoming model prompt can wake the Fallback coordinator.
2. The coordinator chooses the primary role. Explicit role requests remain authoritative.
3. It may request up to two parallel helper models when independent analysis will materially improve the result. Helpers run concurrently and provide reference notes to the primary model; they do not execute tools or actions.
4. The active model can also ping the coordinator mid-task for additional independent help; this is bounded to two requests per user turn.\n5. For complex, ambiguous, consequential or multi-step work, the coordinator may review the primary response. If it finds a substantive issue, the primary model gets one bounded revision opportunity.
6. If coordination is unavailable or returns an invalid plan, deterministic routing continues. Existing sequential model failover remains available if the primary model fails.

## Safety, privacy and cost boundaries

- All four models remain on the approved OpenRouter free-model catalogue. Paid routes and paid fallback remain blocked.
- No model is continuously generating when idle. Coordinator inference happens on demand.
- Parallel work is capped at two helper models per request. Review and revision are conditional, not automatic.
- Coordinator and helper prompts are informational only. They cannot execute tools, authorise actions or override the protected Aster Core identity, privacy rules or application permissions.
- The primary model remains responsible for tool calls. Existing MCP scope checks, Discord allowlists and owner-approval rules remain authoritative.
- Live inference still requires the configured API key, explicit external-processing consent and owner activation. This update does not change those switches.
- Multiple inferences consume the same provider account quota. A normal prompt now generally uses one coordinator call plus one primary-model call; complex prompts can use additional helper/review calls. OpenRouter free-tier limits still apply.

## Diagnostics

The runtime status now includes coordinator mode, coordinator call count, parallel helper count, review count, maximum helper concurrency and the last validated routing plan. Individual responses include orchestration metadata indicating whether coordination and helpers were used.

## Version metadata

- Node package: 1.3.3.9
- Android Companion: 1.3.3.9, versionCode 66
- Windows Companion: 1.3.3.9

## Verification

Automated Node tests, Android signed build and Windows build are triggered by the main-branch changes. Device-side verification is still required for real OpenRouter model selection, provider quota behaviour, concurrent helper requests and end-to-end Companion chat.

## Next planned release

**1.3.4.0 — Web Searching.** This is the next planned feature scope, not part of 1.3.3.9.
