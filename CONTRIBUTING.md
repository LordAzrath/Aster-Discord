# Contributing to Aster

Aster is a personal, local-first project. The source is public so it can be
read, audited and installed by its owner from any device — that does not make
it a supported open-source product.

## Licence and reuse

There is currently **no licence file**, so default copyright applies: the
code is not licensed for reuse, redistribution or derivative works. If that
changes, a `LICENSE` file will say so explicitly. Until then, please do not
copy Aster into other projects. (This section records the current status; it
is not legal advice.)

## Support

No support is offered. Issues and pull requests may be read, but there is no
response-time commitment, and changes that do not fit the owner's
Android/Termux + Windows, free-and-local-first setup are unlikely to merge.

## Development

- Node.js 22.13 or newer is required (built-in SQLite).
- Install exactly the committed dependencies: `npm ci`
  (never `npm install` — `package-lock.json` is the source of truth).
- Run `npm run check` (syntax + version-consistency) and `npm test` before
  proposing a change.
- `package.json` holds the single release version. Every other version
  surface (Android, Windows, README, dashboard, manifest, service worker,
  changelog heading) must match it; `scripts/check-version-consistency.js`
  enforces this and runs as part of `npm run check`.
- GitHub Actions are pinned to full commit SHAs with a version comment;
  Dependabot keeps them current. Pull-request workflows are read-only and
  build unsigned/debug artefacts; signing and publishing happen only in the
  protected release jobs. `publish-release.yml` is the only workflow that
  publishes a GitHub Release, with versioned assets, `SHA256SUMS.txt`, an
  SBOM and provenance attestations, and it never overwrites published files.
- Never commit `.env`, tokens, credentials, Memory data, backups or signing
  keys. See SECURITY.md.
