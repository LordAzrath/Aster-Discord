# Aster 1.3.3.6

## Per-message instructions and MCP discovery

- Every new chat message now forces a fresh local MCP `tools/list` discovery before model inference, rather than waiting for a request classifier to decide whether tools should be attached.
- The system message is rebuilt for every turn with Aster Core identity, the selected role instructions, the selected model route, and the complete currently visible MCP catalogue.
- Each catalogue entry includes its exact tool name, full description and JSON input schema. The same discovered tools are attached as callable function definitions (up to the provider's 50-tool request limit).
- Ordinary conversation still receives the catalogue, but instructions tell the model not to call tools unless they materially help. When MCP is unavailable, ordinary conversation can continue with an explicit no-tools instruction; requests requiring live data or writes fail closed instead of inventing results.
- Hide All now hides personal Memory, conversation and archive context without removing protected Aster identity, safety rules, model-routing information or MCP instructions. Hide Memory and Hide History continue to hide their corresponding data and tools.

## Complete Memory and Historian connection

- The MCP server now exposes the protected Core and identity instructions through a dedicated read-only tool.
- A consolidated Memory Workspace tool covers owner-scoped record search/listing, record detail, revision history and comparison, organisation metadata, bookmarks, categories, aliases, collections, pending review queue, SQLite Reader catalogue/folders/tables, maintenance reports, duplicate detection, record timelines, integrity verification and non-destructive SQLite/FTS optimization.
- Ordinary Memory create, edit, delete and restore requests are applied directly by the authenticated internal MCP owner tool without a consent prompt or review queue. Delete is a recoverable archive operation. Protected Core instructions and identity/security rules remain read-only and cannot be modified through the ordinary Memory tool. Optional review proposals remain available only when the owner explicitly asks for one.
- The MCP credential can access owner-scoped Memory reads only when the configured owner remains authorised. The general REST credential cannot access those owner-only routes. Server-scoped records remain restricted to allowlisted guilds.
- Core instructions and identity guidance are injected on every turn and cannot be hidden by Hide Core, Hide Instructions or Hide All. Hide All still hides personal Memory records, archive/history and conversation context. Tool definitions remain discoverable; execution respects the current visibility restrictions.
- Memory and Historian requests always trigger live tool discovery. If the local Memory connection is unavailable, Aster must say so rather than pretend it recalled or changed a record.

## Model identity and reporting

- Every model request receives the selected agent role, provider and exact selected model ID/label in its system instructions.
- The OpenRouter adapter now captures the model and inference-provider identifiers returned by the provider response when available.
- The runtime records the last successful model selection and separately reports whether the model and inference-provider identifiers were returned by OpenRouter or are only known from Aster's selected route.
- The authenticated Companion chat API returns structured `modelInfo`; safe model/provider metadata is stored with each assistant message and survives chat-history reloads. Android and Windows Companion display the model label, agent role, whether the model ID was provider-confirmed, and the inference provider only when OpenRouter reports it.
- Aster does not guess when OpenRouter omits actual routing metadata. In that case the UI explicitly labels the information as the selected route rather than claiming it is the confirmed upstream model.

## Request sizing and reliability

- The OpenRouter request character ceiling is raised to 180,000 so a maximum-length 48,000-character user message can coexist with the full MCP catalogue and bounded context.
- Existing 48,000-character per-message limits, ten-minute Companion request timeout, free-only model policy, local quotas, allowlists and owner-approval boundaries remain in force.

## Coordinated release

- Node package: **1.3.3.6**
- Android Companion: **1.3.3.6**, version code **63**
- Windows Companion: **1.3.3.6**
- Direct-to-main release; no pull request or merge is required.
