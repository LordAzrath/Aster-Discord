# Aster Publicity — Repository Exposure Audit

Run `Publicity`, `Public Audit`, `Repository Audit` or `Aster Publicity` from Termux after updating Aster.

The command is read-only. It does not change repository visibility, GitHub settings, credentials, local files or remote content. It reports pass/warning/failure counts and suppresses detected credential values.

## Coverage

- Fetches configured Git refs and tags, checks local Git object integrity and counts reachable commits.
- Runs Gitleaks across the available Git history when installed. Without Gitleaks, it explicitly warns that a full historical secret scan was not performed.
- Checks tracked filenames for environment files, private keys, databases, logs, backups and credential-like names.
- Checks current tracked files for common high-confidence token/private-key patterns without printing matching values.
- Reviews common runtime-data paths, generated files, binaries and `.gitignore`.
- When GitHub CLI is installed and authenticated, inspects repository visibility/metadata, Actions secret and variable names (never values), artifacts and branch-protection availability.
- Flags workflow markers requiring manual review, including `pull_request_target` and broad write permissions.
- Checks README/docs presence and licensing.

## Before running

1. Update Aster and run `Publicity`.
2. Install Gitleaks using a trusted, current distribution method supported by the device, then rerun. Do not treat a run without Gitleaks as a complete history scan.
3. Install/authenticate GitHub CLI if repository settings and Actions metadata are to be inspected.
4. Review every warning and failure. A clean automated scan is not proof that no secret exists.
5. If a credential was ever committed, revoke/rotate it even after deleting it from the current files. Removing a secret from the latest commit does not erase historical copies.
6. Check issues, pull requests, discussions, releases, workflow logs/artifacts, screenshots, documentation, commit messages and any external mirrors manually.

## Publication gate

Do not change a private repository to public while any failure remains. Resolve warnings, especially missing Gitleaks history coverage, missing/unclear licensing, unreviewed workflow permissions, or uninspected GitHub settings. The audit never publishes the repository automatically; visibility change is a separate deliberate GitHub action.

## Limitations

This is a triage tool, not a security certification. It cannot inspect secrets in external systems, private forks/mirrors, deleted refs unavailable to the clone, private copies, all binary formats, GitHub-hosted data not exposed by the authenticated CLI, or semantic disclosure in every document. It does not revoke credentials or rewrite Git history.
