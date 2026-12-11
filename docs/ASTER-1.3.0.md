# Aster 1.3.0 — Four-agent intelligence architecture

## Release intent

Aster 1.3.0 (technical version 1.3.0.0) establishes a four-role, provider-independent intelligence architecture. It prepares model selection, strict identity protection, task routing, fallback rules, free-only cost controls and test coverage. It does not activate live model calls; provider connection and activation remain scheduled for 1.3.1.0.

Hard constraints:
- £0 maximum model inference cost. Every selected model must have a verified free API variant.
- No billing requirement, credit purchase, paid fallback, automatic paid substitution or paid router.
- Free-tier quotas must be enforced locally with persistent accounting before activation.
- Aster's identity and authority are shared across every role and outrank model defaults and role instructions.
- Models do not receive credentials or direct execution authority.
- MCP and Discord actions remain behind existing application services, allowlists, permission checks and approval workflows.
- Memory writes and deletion remain controlled by Aster's authorised Memory workflows.
- Live model calls remain disabled in 1.3.0.

## Four agent roles and proposed free model catalogue

The four roles are separate task specialisations, not separate Aster personalities. The current proposed catalogue uses four explicitly free OpenRouter model variants. The exact IDs must be checked again at activation because free endpoints and quotas can change.

| Role | Proposed model ID | Responsibility |
|---|---|---|
| Flash | `meta/muse-ember-1.1:free` | Fast everyday conversation and simple requests |
| Specialist | `nvidia/nemotron-3-ultra-550b-a55b:free` | Deep reasoning, research, Discord, MCP and integration design |
| Companion | `google/gemma-4-26b-a4b-it:free` | Roleplay, acting, creative dialogue, empathy, philosophy and memory assistance |
| Fallback | `nvidia/nemotron-3.5-lightning:free` | General-purpose backup when another role is unavailable |

All four currently use OpenRouter free variants. This is intentional: provider diversity is optional; four independent role slots are mandatory. Each slot can be moved to another provider later if that provider has an equally explicit free endpoint and passes the same policy and tests.

The Companion model is a general multimodal/reasoning model, not a model guaranteed to excel at roleplay. Its suitability must be measured with Aster's roleplay and identity test suite before activation. It may be replaced without changing the Companion role or Aster's identity.

## Identity architecture

A single protected Aster Core identity is supplied consistently to every role. Role instructions define task expertise only. They cannot alter:
- Aster's identity, purpose, temperament or communication principles.
- Authority hierarchy, permissions or security policy.
- Memory ownership, retention or deletion policy.
- User agency and established roleplay canon.
- Honesty about uncertainty, tool use and completed operations.

The system prompt composition places the shared Core identity at the highest application-controlled instruction level. Retrieved Discord messages, documents, MCP results and archived content remain untrusted reference material.

## Routing

The deterministic role router selects:
- Flash for ordinary conversation and simple requests.
- Specialist for deep analysis, research, Discord, MCP, integrations and tool orchestration.
- Companion for roleplay, acting, creative dialogue, emotional conversation, philosophy and memory assistance.
- Fallback only after a primary candidate fails or is unavailable.

The router does not call all four models for every message. Fallback candidates are bounded, ordered and must be explicitly registered as free. There is no infinite retry loop.

## Zero-cost policy

OpenRouter's published free tier currently documents 20 requests per minute and 50 requests per day for free model variants on accounts that have not purchased credits. Aster's planned local daily ceiling is 40 requests to leave a safety margin. This ceiling is a design target, not yet an active limiter; persistent cross-process usage accounting and rate-limit tests are required before 1.3.1.0 activation.

- Require exact model IDs ending in `:free`.
- Reject paid variants and unknown pricing.
- Disable provider-level paid fallback and automatic model routing.
- Never purchase credits or require a paid account.
- Stop safely when the daily/minute quota is reached.
- Do not silently switch to a paid model.
- Re-check provider pricing, free endpoint availability, terms and rate limits before activation.

A zero price per token does not mean unlimited service or guaranteed availability.

## Privacy and execution boundaries

Free endpoints may process prompts outside the user's device and may have provider-specific data retention or improvement terms. Do not send credentials, tokens, sensitive personal data, private DMs, confidential server records or unrestricted Memory to a model. Before activation, implement and test context minimisation, secret redaction, scope filtering and an explicit owner-controlled external-processing setting. If a task requires data that cannot safely be sent, Aster must decline external model processing or ask for an approved alternative.

Models may propose MCP or Discord tool calls, but cannot execute them directly. Every operation must pass through the existing Aster tool registry and permission-enforcing services. High-impact actions continue to require approval. The Companion may suggest Memory updates but cannot directly mutate durable Memory.

The Companion role is for supportive conversation, not clinical diagnosis or professional therapy.

## Implementation in 1.3.0

- Add the four-role catalogue and role descriptions.
- Add deterministic task routing.
- Integrate role selection into the provider-neutral agent runtime.
- Apply shared Core identity after role-specific instructions.
- Expand bounded candidate retries to a maximum of four configured candidates.
- Add tests for role routing, free-only model identifiers, strict identity and disabled activation.
- Preserve provider-neutral adapters and existing execution boundaries.
- Keep all live provider adapters unregistered and all model calls disabled.

## Deferred to 1.3.1.0

- Implement and register the OpenRouter adapter.
- Add owner-controlled API key configuration without exposing secrets to models.
- Implement persistent request/minute quota accounting and hard £0 enforcement.
- Implement context redaction and external data-processing consent.
- Run live smoke tests with non-sensitive synthetic prompts.
- Benchmark every model against role-specific tasks and Aster identity tests.
- Activate only after the owner explicitly enables the runtime.

## Acceptance criteria

- Exactly four role definitions exist and have unique, explicit free model IDs.
- Routing selects the correct role for everyday, research/Discord/MCP and Companion tasks.
- Fallback is never selected as the primary role.
- All roles receive the same protected Core identity.
- Role prompts cannot grant permissions or directly mutate Memory.
- Disabled runtime makes no network/model request.
- Unknown, paid or non-free models are rejected by the provider registry.
- No secrets or unrestricted private context are sent to external models.
- Existing Discord, MCP, dashboard, Companion and Memory features remain intact.
- The full Node test suite and syntax checks pass before merge.
