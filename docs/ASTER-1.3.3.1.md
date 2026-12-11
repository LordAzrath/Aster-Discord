# Aster 1.3.3.1 — provider diagnostics and reliability fixes

Release scope: shared Node runtime/API, Android Companion and Windows Companion metadata.

## OpenRouter setup and diagnostics

Live AI remains opt-in. The local `.env` file must contain all of the following:

- `AI_PROVIDER=openrouter`
- `OPENROUTER_API_KEY=<your key>`
- `AI_EXTERNAL_PROCESSING_ENABLED=true` — explicit consent to send chat context to OpenRouter.
- `AI_ENABLED=true` — activates model calls after the provider is configured.

Both boolean switches remain false in `.env.example`; Aster does not silently enable external processing or model calls.

Companion Chat now receives a specific setup explanation instead of a generic "no free model" message. It distinguishes disabled AI, missing external-processing consent, missing API key and unsupported provider configuration.

The new owner-only **Test OpenRouter connection** action calls OpenRouter's authenticated key-information endpoint (`GET /api/v1/key`). It validates the saved key without requesting model inference and does not reserve or consume an Aster model-request quota entry. The result reports safe key metadata only; it never returns the API key.

This test confirms key authentication and provider reachability, not that a particular free model is currently available. Free-model availability and OpenRouter's independent account-side quota still apply.

## Context Hide/Show

- **Show Memory** now clears hidden folder entries under Core, Servers, Users and Misc, restoring the whole Memory tree after Hide All.
- **Show History** clears hidden Archive descendants, restoring the whole history tree.
- **Show Core** clears hidden Core descendants.
- Companion success feedback now displays the actual saved hidden-section and hidden-folder state returned by the API.
- Visibility changes remain non-destructive: saved Memory, instructions, archive and conversations are not deleted.

Folder-level Show remains scoped to the selected folder subtree; it does not unhide unrelated folders.

## Discord validation and error handling

- Corrected double-escaped numeric-ID regular expressions in the access-control store, approval broker and Discord structural/moderation service. Valid Discord snowflakes are accepted; malformed IDs remain rejected.
- Provider failure records no longer return arbitrary exception text. They retain safe provider/model identifiers, bounded error codes and HTTP status metadata only, avoiding accidental leakage of credentials or private provider details.
- MCP-unavailable write failures now explicitly say that the local MCP catalogue is not responding and that no Discord action was attempted.

## Companion and release metadata

- Android Companion: **1.3.3.1**, version code **57**.
- Windows Companion: **1.3.3.1**.
- Node package: **1.3.3.1**.
- Android diagnostic output now reads the actual build version instead of a stale hardcoded value.
- Windows Companion CI now runs only when shared runtime, tests, Windows files, packaging scripts, package manifests or its own workflow change. Manual runs and version-tag builds remain available.

## Verification and data preservation

Regression coverage was added for the OpenRouter key test, Hide All followed by Show Memory/History, all-role MCP-capable routing, safe failure details and updated Companion chat contracts. The previous stale 40/day quota assertion was corrected to the established 1,000/day local ceiling.

Existing local `.env`, `data/`, `Memory/`, conversation archives, Companion preferences and credentials are not migrated destructively. Do not uninstall the Android app or clear its storage to update.

The signed Android APK and Windows package are produced by their GitHub Actions workflows. Device-side installation and live Discord/OpenRouter checks must still be completed on the user's device; CI success alone does not prove device connectivity.
