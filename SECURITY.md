# Security policy

Aster is a private, local-first Discord bot and control centre. The source is
public, but a public repository does not imply public use, support, or a
licence to reuse the code (see CONTRIBUTING.md).

## Supported versions

Only the latest coordinated release is supported. Security fixes land on
`main` and ship in the next release; older releases do not receive backports.
Check the version in `package.json` / the README release line before
reporting an issue.

## Reporting a vulnerability

- Preferred: GitHub private vulnerability reporting for this repository
  (Security tab → Report a vulnerability), if enabled.
- Otherwise open a GitHub issue that describes the problem **without**
  including tokens, credentials, private message content, or personal data,
  and say that you have details to share privately.
- If a Discord bot token or provider API key is exposed, reset it immediately
  in the Discord Developer Portal / provider console; do not wait for a reply.

## Secrets

- Never commit `.env`, bot tokens, provider API keys, database passwords, or
  Notion integration secrets. `.env.example` contains placeholders only.
- Runtime credentials stay on the device running Aster. Backups include
  `.env`, API credentials and Memory: treat backup files as secrets.
- Logs and API error responses pass through structured secret redaction
  (`src/services/redact.js`), but redaction is a safety net, not a licence to
  paste logs publicly. Review before sharing.

Aster never needs Administrator and warns at startup if it is granted in any
joined server. Grant only the feature presets in `docs/PERMISSIONS.md`
(generate an invite with `node scripts/discord-invite.js <applicationId> [preset...]`).
Role hierarchy and channel overwrites still bound every action.

## Access and autonomy model (current behaviour)

- Any member of a joined server may talk to Aster; there is no member/server
  allowlist. Non-owner requests are confined to the server they are speaking
  in (channel-to-guild is resolved server-side) and to a read/routine-write
  tool allowlist.
- Moderation, structure, Memory, Code and delivery require the configured
  owner identity plus the matching credential scope. A generic `propose`
  credential is routine writes only and cannot execute them; there is no
  self-approval and no self-generated confirmation.
- The owner panic stop (`POST /api/v1/panic-stop`, owner Companion) pauses
  passive activity, model calls, deliveries and autonomous writes while
  health/status and reads remain available. `ASTER_PANIC_STOP=1` forces it
  at startup; `ASTER_PASSIVE_ACTIVITY=0` pauses passive activity only.

## Data handling

- Owner (`misc`) Memory never enters non-owner model context; non-owners
  retrieve only their own user records and the current server's records.
- Message archiving has owner-configured retention (kept until configured by
  default), per-server/channel disable lists, per-user opt-out and
  owner-gated erasure. See `docs/PRIVACY.md`.
- Log access decisions and operational errors without unnecessarily copying private conversation content.
- Local administration (Companion, Memory management, Code workspace) is
  restricted to the configured owner.
- Supported Discord actions — including moderation and structure changes —
  execute autonomously after live Discord permission and role-hierarchy
  checks at execution time; there is no owner approval prompt for them.
  Discord's own permissions still bound what Aster can do: do not grant
  Administrator. Grant only the permissions the enabled features need, and
  remove Administrator if it was granted during setup.
- The optional Muse MCP gateway is disabled by default, binds only to
  `127.0.0.1:8790`, pairs with a regenerating one-time code locked to a
  single Discord server, and has pause/kill-switch/revoke controls. Reach it
  remotely only through Tailscale Serve HTTPS to port 8790 with exact
  `ASTER_MUSE_MCP_ALLOWED_HOSTS`; never expose the dashboard (8787) or REST
  API (8788), which are loopback-only.
- Public installation does not imply public use.

- Aster durably archives captured Discord messages (including edits and
  deletion-observed content where Discord exposes it) in a local SQLite
  database, and keeps curated Memory records with revisions. This data stays
  on the device unless the owner exports it.
- Presence/typing awareness data is short-lived, in-memory only, and is not
  written to Memory.
- Model calls use OpenRouter free models only when an API key is configured,
  explicit external-processing consent is enabled, and the owner has
  activated AI. Content sent for a model turn is processed by OpenRouter and
  the routed provider; do not enable this for servers whose members have not
  been told. No paid model calls are made.
- Keep private-user memory separate from shared server memory, and never
  pass GM-only information into player-facing context.

## Model provider

OpenRouter is optional and off by default. Enabling it requires the owner's
key plus explicit external-processing consent; only free models are used,
with per-user/per-server/passive sub-quotas and an owner reserve inside the
shared daily allowance. Do not add a paid route or paid fallback.

## Local dashboard

- The Node.js dashboard binds to 127.0.0.1 only and rejects non-loopback Host headers.
- Dashboard API requests require a random per-process bearer token; write actions validate Origin and are rate-limited.
- Dashboard sends and replies suppress user, role, and everyone mentions by default.
- Joined-server messages are archived locally (see `docs/PRIVACY.md` for retention/opt-out/erasure).
- The Android Companion uses Termux's documented RUN_COMMAND interface and communicates with the Aster dashboard over loopback. The optional floating overlay was removed in 1.2.16; no display-over-other-apps permission is required by the Companion.
- Discord-supplied URLs rendered by the dashboard are scheme/host
  allowlisted (https only; images only from exact Discord image hosts,
  matching the Content-Security-Policy).
- Do not expose local Aster ports through a tunnel, router port-forward, or
  public reverse proxy (the single exception is the Muse gateway via
  Tailscale Serve described above).

## Release verification

- Releases are published by one coordinated workflow with versioned asset
  names, a `SHA256SUMS.txt`, a CycloneDX SBOM, and build-provenance
  attestations. Published assets are not overwritten.
- Windows: download `install-windows.ps1` and `SHA256SUMS.txt` from the
  release, verify the script's hash, read it, then run it. The installer
  verifies the ZIP's SHA-256 before installing and refuses unverified
  packages. Do not pipe a remote script straight into PowerShell.
- Android: `Update App` verifies the APK's checksum, package name,
  versionCode/versionName and signing-certificate fingerprint before
  handing it to the Android installer, and fails closed if a verifier tool
  is unavailable.

