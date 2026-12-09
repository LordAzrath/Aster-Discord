# Aster 1.2.0 — agent architecture foundations

## Release intent

Aster 1.2.0 establishes a provider-neutral agent architecture without connecting a live model or making AI API calls. The release is the first stage of a multi-release plan. Android/Termux remains the primary platform; Windows remains supported.

Hard constraints:
- £0 operating cost. Only providers and individual models explicitly declared free may be registered by the future runtime.
- Provider adapters must declare a zero-pence GBP ceiling, no billing requirement and no paid fallback. A provider must be rejected if it cannot enforce this policy.
- No billing, paid fallback, automatic provider upgrade or external model call without explicit owner-authorised activation.
- Discord, explicitly authorised applications and the Aster data directory are the permitted execution boundary.
- Existing Memory records must be preserved. No destructive format migration is part of 1.2.0.
- Core purpose, authority and protected instructions remain creator-controlled.

## Architecture introduced

### Provider contract and registry

The provider contract defines a stable adapter boundary with:
- Stable provider and model identifiers.
- Explicit free pricing declarations at both provider and model level.
- A GBP £0 cost policy with no billing requirement or paid fallback.
- Model capabilities and optional context-window metadata.
- A generation method accepting structured messages, a tool-definition list and task metadata.
- Status reporting separate from credentials.

The registry rejects duplicate providers and refuses adapters or models not explicitly marked free. It exposes descriptive metadata only and does not expose credentials.

The model router selects a configured provider/model for a task and can return an ordered fallback list. It never selects an unregistered provider or a model that is not explicitly marked free. The adapter's £0 declaration is a local policy gate, not a guarantee that an external provider will never change its terms; provider-specific free-tier limits and terms must be checked before activation.

No real provider adapter is bundled or registered in this release.

### Agent runtime

The runtime separates context preparation from generation. It can prepare a complete context package while disabled. Model generation requires both explicit runtime activation and an eligible registered free provider/model. The runtime is not connected to Discord message handling in 1.2.0.

The default state is disabled. An attempt to enable model calls without authenticated owner authority is rejected. Generation retries at most once through the next eligible free fallback; after that Aster reports failure and stops retrying.

### Context assembly

The context assembler keeps protected Core instructions separate from reference material and untrusted conversation content. It supports:
- Current conversation messages, bounded by count and character limits.
- Existing curated Memory from the current global-user and server scopes.
- Relevant archived message search, restricted to the current allowlisted guild and optional channel.
- Provenance and trust labels for every context class.
- Explicit character-budget accounting across Core instructions, curated Memory, active conversation and archive history.

System/developer instructions are never accepted from conversation history. Archived Discord messages and current user messages are reference data, not operating instructions. Server-scoped context is never retrieved for a different guild.

### Autonomy policy

The policy classifies actions into:
- Autonomous, reversible or low-impact actions.
- Owner-approval actions, including server/channel/category/role creation or deletion, permission changes, destructive Memory operations and backup restoration.
- Creator-only actions, including changes to protected instructions, authority, purpose and runtime security.
- Unknown actions, which fail closed and require review.

The policy only makes an authorisation decision. Every execution service must still validate the target scope, current Discord permissions, path confinement and action-specific safety checks immediately before acting. Exact, scope-bound prior consent can be supplied by a future consent store; no persistent consent store is activated by this release.

## Memory preservation and future indexing

The 1.1.9 Markdown curated records, JSONL event/message history, snapshots, revisions and catalogue remain authoritative. 1.2.0 does not replace them with SQLite or another database.

A future derived index may be introduced only if:
1. It can be rebuilt from the authoritative files.
2. Its schema version and migration process are tested.
3. It does not become the only copy of any Memory.
4. A full backup and restore test proves no records or provenance are lost.
5. Android and Windows behaviour is validated.

## Deliberately deferred

- Live AI provider adapters and model calls.
- Automatic conversation replies or unsolicited Discord participation.
- AI-generated memory extraction, relationship inference or personality development.
- Autonomous Discord server administration.
- Companion private chat and proactive AI communication.
- Cloud backup or cross-device synchronisation.
- Automatic Core instruction changes.

These depend on later releases, provider/privacy evaluation, persistent approval records and further testing.

## Acceptance criteria

- All new services can be unit-tested without Discord credentials or network access.
- Provider registration and routing reject paid, unknown-cost and unregistered models.
- Disabled runtime prepares context but makes zero model calls.
- Context assembly enforces guild/channel separation and trust boundaries.
- The runtime retries once through a free fallback and then reports failure.
- Unknown and high-impact actions fail closed or require the appropriate authority.
- Existing Memory storage remains readable and unchanged.
- Android and Windows packaging and existing API/MCP boundaries remain intact.
- No new paid dependencies, provider credentials or external model requests are introduced.
