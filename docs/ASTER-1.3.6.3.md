# Aster 1.3.6.3 — Termux updater confirmation fix

Coordinated release: Node runtime **1.3.6.3**, Android Companion **1.3.6.3** (version code **81**) and Windows Companion **1.3.6.3**.

## Fixes

- Normalize the Termux updater's Y/N response by removing carriage returns and surrounding whitespace and comparing case-insensitively. Valid affirmative replies now proceed instead of being incorrectly treated as a decline.
- Give each verified pre-update backup a unique filename using the updater process ID, avoiding collisions when updates are started within the same second.
- Preserve the existing stash-based protection for local tracked and untracked files; no local files are discarded by this fix.

## Verification

- The updater's acceptance path is covered by the existing end-to-end local Git remote test.
- Node, Android and Windows version metadata are synchronized at 1.3.6.3.
