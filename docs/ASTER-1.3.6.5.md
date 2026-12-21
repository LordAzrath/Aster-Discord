# Aster 1.3.6.5 — agent chat, authority hardening and release trust

1.3.6.5 builds on the 1.3.6.4 Muse MCP bridge (live-paired and read-verified
on the owner's device on 21 December 2026). Existing pairing credentials keep
working after updating; no re-pairing is required.

## Muse bridge (60 tools)

- New `aster_agent_chat`: talk to Aster's own AI through the bridge, with
  per-session continuity, guild lock (including channel-only tool calls),
  audit, pause/kill-switch respect and rate bounds.
- New `aster_list_automod_rules` read tool.
- Secret-free pairing/auth diagnostics (failure reason categories, last
  failure time, attempts remaining) in bridge status, `Muse Status`,
  `Muse Test` and the dashboard. Codes/tokens are never logged.
- New bare-model command `Muse Serve [On|Status|Off]` (44 registry
  commands): diagnoses and manages the tailnet-only Tailscale Serve route to
  `127.0.0.1:8790`. Never Funnel, never ports 8787/8788.
- `_meta.idempotencyKey` behaviour documented in `docs/MUSE-BRIDGE.md`.

## Authority and privacy

- Credential scopes split by authority class; a generic `propose` credential
  is routine writes only and cannot execute moderation/structure/Memory/Code/
  delivery. No self-approval and no self-generated confirmations.
- Owner (`misc`) Memory never enters non-owner model context; non-owners get
  an actor-aware tool allowlist and server-side channel-to-guild confinement.
- AI sub-quotas (per-user/per-server/passive, owner reserve) and a panic stop
  (`POST /api/v1/panic-stop`, `ASTER_PANIC_STOP=1`) that pauses passive
  activity, model calls, deliveries and autonomous writes while reads and
  health keep working.
- Message archiving: owner-configured retention (kept until configured by
  default — nothing is deleted on upgrade), per-server/channel disable,
  per-user opt-out and owner-gated erasure. See `docs/PRIVACY.md`.
- Discord permission presets and invite generator (`docs/PERMISSIONS.md`);
  startup warning if Administrator is granted. `.env.example` placeholders.
- Windows Companion scope migration and clean-install owner/AI setup.

## Release trust

- One coordinated publisher with versioned, checksummed assets, CycloneDX
  SBOM and build-provenance attestations; published assets are not
  overwritten. PR workflows are read-only and unsigned; signing/publishing
  runs only in the protected `release` environment. Actions are SHA-pinned
  with Dependabot updates.
- `npm ci` everywhere from the committed lockfile; updater reports dependency
  changes.
- Windows installer verifies SHA-256 against the release `SHA256SUMS.txt`
  (no pipe-to-PowerShell install path). Android `Update App` verifies APK
  checksum, package, version and signing-certificate fingerprint and fails
  closed if verifier tools are unavailable (`pkg install aapt2 apksigner`).
- Version single-source-of-truth check wired into `npm run check`;
  dashboard URL scheme/host allowlist; structured secret redaction in logs
  and API errors.

## Behaviour changes to note

- Generic REST credential can no longer perform moderation/structure/timeout.
- Non-owner model context no longer includes owner Memory.
- Default AI sub-quotas apply inside the shared daily allowance.
- Windows installer refuses pre-1.3.6.5 releases; Android Update App refuses
  artifacts without checksums/verifier tools.

## Deferred

- Licence decision and GitHub repository description (owner decisions).
- Full OpenAPI route parity, log rotation, rotating session tokens,
  server-initiated MCP notifications.
