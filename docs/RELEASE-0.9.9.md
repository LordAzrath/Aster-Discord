# Aster 0.9.9 — Activity & Intelligence

Status: development branch; not yet a released or device-verified build.

## Event Engine

The Event Engine is the shared event path for Discord, Gateway and runtime events. It keeps a bounded in-memory event buffer, tracks unread state, deduplicates repeated event IDs, limits notification bursts, and records notification delivery status.

Event lifecycle:
1. Detect the event.
2. Apply the existing authorised-user and allowlisted-server policy.
3. Record accepted activity or a safe filtered-event counter.
4. Queue a native Companion notification when the event category requires one.
5. Update the event with the Companion HTTP acknowledgement result.

The notification adapter remains loopback-only at 127.0.0.1:8789 and uses the existing 256-bit local bearer token. It now has asynchronous send acknowledgement and an authenticated health check. A request being opened is not counted as a delivered notification.

## Events currently routed

- Authorised direct messages.
- Mentions of Aster and replies to Aster in allowlisted servers.
- Reactions to messages authored by Aster.
- Slash-command failures.
- Discord client errors and warnings.
- Gateway disconnect, reconnect, resume and shard errors.
- Unhandled promise rejections, runtime warnings and best-effort uncaught-exception monitoring.
- Aster startup and graceful shutdown.

Normal messages that do not address Aster are not sent as notifications. Filter counters are available in the event health metrics.

## Activity Centre

The normal Companion app continues to load the local dashboard. Its Activity Centre provides filters for messages/mentions, errors, connection events, warnings and reactions; search; unread status; mark-read; and clear event history.

Event history is intentionally memory-only and bounded. Clearing the event history does not delete Discord messages or service logs. Existing Discord message browsing remains read-only except for explicitly permission-checked actions.

## Health and message browsing

- Authenticated /api/health reports Gateway state, local Companion notification bridge status, Node runtime memory/uptime and event counters.
- Authenticated /api/events supports bounded event listing and category/unread filters.
- Authenticated /api/notification-settings reads and saves category preferences to a private local JSON file under the ignored data directory.
- Message routing is isolated in a tested policy module; only authorised DMs and allowlisted-server mentions/replies are eligible for alerts.
- Message browsing fetches up to 100 messages per page and supports cursor-based paging backwards through channel history. The dashboard can search loaded messages by text/author and date.
- The dashboard can edit or delete only messages authored by Aster; deletion requires an explicit confirmation and rechecks authorship at execution time.

All server/channel access remains allowlist- and permission-scoped.

## Privacy, security and cost

- Credential-shaped strings and bearer values are redacted from event titles/bodies before storage or notification.
- No Discord credentials are included in event records or diagnostics.
- Message previews and event history remain in process memory; no new durable message-content store is introduced.
- The dashboard and notification bridge remain loopback-only and authenticated.
- AI provider remains mock. No model calls, paid API, external MCP server or Make credits are used.
- Android source is unchanged in this first 0.9.9 pass; the installed Companion loads the updated local dashboard from Termux. A new APK is not required for these dashboard-side changes.

## Release gates

- All source syntax checks and automated tests pass.
- Review the PR diff and verify CI.
- After merge, update Termux source and fully restart Aster.
- Open the installed Companion app, refresh the dashboard and run System health.
- Verify a real mention, reply, authorised DM, reaction to an Aster message, Gateway reconnect, and a safe test error path.
- Confirm notifications are attributed to Aster Companion and that the Activity Centre shows delivery status.

A successful CI run does not prove device-level Android notification delivery.
