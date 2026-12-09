# Aster 1.1.8 — API and MCP hardening

## Scope

This release is a reliability and protocol-quality pass over the shared Android/Termux and Windows REST API, MCP stdio server, and Companion approval integration.

## MCP transport and safety

- MCP calls now have a bounded 10-second request timeout and a 1 MiB response ceiling. Oversized responses are cancelled instead of being buffered without limit.
- MCP accepts only the local http://127.0.0.1 API origin, validates every route as an Aster API v1 path, and never forwards credentials to another host.
- Network errors are converted to safe, actionable messages; raw transport exceptions are not echoed to MCP clients.
- MCP tool metadata explicitly marks reads as read-only and proposal creation as non-destructive. No MCP tool can approve or execute Discord mutations.
- Existing stdio-only transport, separate MCP credential, allowlists, and Companion-only approval remain unchanged.

## REST API and approvals

- API version and capability metadata identify 1.1.8 consistently.
- Discord/API upstream failures are classified as gateway errors or rate limits rather than misleading client validation errors.
- Request and response limits, per-client throttling, loopback binding, scoped credentials, and proposal-only writes remain enforced.
- API and MCP writes continue to require Companion review and approval. Delete proposals still require exact second confirmation.

## Compatibility

- Android Companion version: 1.1.8 (version code 32).
- Windows Companion remains the same desktop target and uses the shared 1.1.8 API/MCP services.
- No paid AI provider, public listener, remote MCP transport, arbitrary shell execution, or privileged Discord intent is introduced.

## Validation

Automated tests cover local-origin enforcement, route confinement, bearer handling, timeouts, bounded response bodies, structured errors, tool annotations, API scope boundaries, approval idempotency, and platform builds.
