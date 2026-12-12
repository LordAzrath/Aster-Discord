# Aster 1.3.4.1 — Architect 1, request reduction and Companion alignment

## Changes
- Android Companion release metadata is aligned to 1.3.4.1 (versionCode 73), so the installed app reports the same release as the Termux runtime.
- Architect 1 is the only available model profile. Architect 2 and paid-model configuration have been removed.
- Legacy persisted Architect 2 selection is normalised to Architect 1 without touching conversation or Memory data.
- Removed the automatic Fallback coordinator call before each response, parallel helper dispatch, independent review and model-initiated coordinator assistance.
- Each ordinary message now starts with one deterministic Architect 1 role model. Sequential fallback remains available for other provider/model failures; HTTP 429 stops model cycling and activates provider backoff.
- Removed the Model Switch command and Termux Widget shortcut. The Model status command remains.
- Enforced a local cap of 20 requests per rolling minute and 50 requests per UTC day for free-model inference.

## Preserved
- Architect 1's Flash, Specialist, Companion and Fallback model roles.
- Deterministic task routing, tool calling, MCP, autonomous public-web research, Discord permissions and approval controls.
- Existing API credentials, conversations, Memory, tasks and other local data.

## Limits
- OpenRouter account/model quotas remain independent and can be lower than Aster's local cap.
- Tool-driven conversations may require additional model turns after the first response, because Aster must process tool results. The removed coordinator/helper/reviewer calls are no longer added automatically.
- Free-model availability and provider-side routing remain controlled by OpenRouter.

## Validation
Run `npm run check` and `npm test` on the device after updating. Inspect the OpenRouter activity log to confirm a normal message begins with one model inference rather than an automatic coordinator request followed by the primary request.
