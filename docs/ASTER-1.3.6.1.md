# Aster 1.3.6.1 — synchronisation and MCP performance

Coordinated release: Node runtime **1.3.6.1**, Android Companion **1.3.6.1** (version code **79**) and Windows Companion **1.3.6.1**.

## MCP and chat responsiveness

- Ordinary conversation no longer starts the local MCP process, enumerates MCP tools or attaches tool schemas to the model request. Chat-only messages go directly to the selected model.
- Requests that need live Discord, Memory, Companion, web research or an action still use MCP. Existing allowlists, live permission checks, owner approvals and external-processing consent remain unchanged.
- MCP tool discovery now uses a ten-minute cache instead of being forcibly repeated for every message.
- Concurrent requests share one in-flight MCP catalogue refresh rather than issuing duplicate `tools/list` calls.
- Tool-enabled requests receive a relevance-ranked subset of the catalogue: normally 24 tools, 32 for passive activity and up to 50 when the owner explicitly asks to inspect the full catalogue.
- MCP diagnostics now record catalogue refresh duration, refresh count, cache hits and cache age/TTL to make future latency regressions easier to identify.
- Health checks reuse the current MCP catalogue rather than forcing another full discovery request.

## Version and installer synchronisation

- Node package metadata is **1.3.6.1**.
- Android Companion metadata is **1.3.6.1**, version code **79**.
- Windows Companion assembly, file and informational versions are **1.3.6.1**.
- The repository landing page no longer carries the long release-by-release changelog. Historical summaries are retained in [CHANGELOG.md](../CHANGELOG.md).
- Added a unified manual release workflow that validates the coordinated version, builds the signed Android APK and Windows x64 package, and publishes both assets to one latest GitHub Release. This matches the Windows installer and Android release download paths.

## Safety and compatibility

- No AI provider, model profile, paid fallback, external-processing consent or provider quota is changed.
- Routine permitted actions continue to use the existing live application checks. High-impact actions remain owner-approved.
- The MCP stdio process remains long-lived after it is first needed; ordinary chat does not wait for it.
- Existing local data, credentials, Memory, conversations and settings are preserved.
