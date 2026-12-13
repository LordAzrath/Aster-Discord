# Aster 1.3.4.3 — Python sandbox, Discord delivery and Historian

## Python in Code
- Python 3 execution is available only on Linux hosts where bubblewrap and prlimit are installed and a live sandbox probe succeeds.
- The approved workspace snapshot is mounted read-only at /workspace. The host home directory is hidden (including a private empty mount over Termux home). The runtime prefix is read-only; /tmp is a 4 MiB ephemeral tmpfs and /output is an 8 MiB ephemeral tmpfs.
- On Termux, only the Python runtime prefix is mounted read-only. Bubblewrap creates an isolated `/data` path skeleton rather than binding Android's full `/data` tree, so other apps' private data is not exposed.
- The process runs with isolated network and process namespaces, a 256 MiB address-space limit, 5 CPU seconds, a 1 MiB file-size limit, 32 file descriptors, an 8-process limit, no core dumps and a short wall-clock timeout.
- The Python interpreter runs with -I -S to ignore user site packages and environment-based import paths. No shell tool or arbitrary filesystem access is exposed.
- Scripts can write generated files only to /output. Aster imports at most 10 UTF-8 files (256 KiB each, 512 KiB total, supported workspace extensions) as separate pending create proposals. The owner must approve each file before it appears in Code or can be attached to Discord; scripts cannot write directly to the real workspace.
- If the host does not support user namespaces (common on some Android/Termux installations), the Code tab keeps Python Run disabled and explains why. It never falls back to unsandboxed Python.
- Every execution still requires a separate owner approval.

## Discord attachments and Delivery Outbox
- Aster can propose one Code workspace file as a Discord attachment. Current Code workspace files are capped at 256 KiB each; the Discord transport has a separate 8 MiB ceiling. The exact file hash is bound to the proposal and checked again immediately before sending.
- Message text and attachments are mutually exclusive in a single delivery.
- The Work tab provides a Delivery Outbox with proposal, approval, immediate-send, scheduled-send, one-shot opener and next-restart opener flows. A restart-armed opener remains dormant until the next Aster process start.
- Scheduled messages use an absolute ISO-8601 timestamp with timezone and can be set up to 30 days ahead. The scheduler polls at one-second intervals; Discord/network delays are recorded in the receipt.
- One-shot openers send once, then wait for a human reply in the same channel. They close after the reply window if no one responds; they never create phantom follow-up work.
- Owners can cancel or reschedule approved pending deliveries, release a scheduled or restart-armed item immediately with an explicit go signal, or manually resolve a delivery-unknown outcome after checking Discord.
- Successful delivery receipts include the Discord message ID, message URL, actual send time and schedule delay.
- Idempotency keys prevent repeated proposal submissions from creating duplicate queue entries.
- If a send is interrupted or its outcome is ambiguous, the state becomes delivery-unknown. Aster does not automatically retry an uncertain send.

## Historian reconciliation
- Add includeLive=true to a channel-scoped memory timeline request to fetch up to the latest 100 Discord messages and merge them with captured history.
- Messages are deduplicated by Discord message ID and sorted by event time. Live-only messages are identified as discord-live.
- The reconciliation result reports archive count, live fetch count, live-only additions and live confirmations.
- Live search can combine indexed archive results with matches in the latest 100 live channel messages.
- History export supports JSON, CSV and Markdown.
- Gateway disconnect/resume, clean stop/reconnect and unclean restart events are reported as interruption windows. A clean boundary can be measured; an unclean process restart has an unknown offline start time. Aster never invents missing message content.

## Additional AI tools
- discord.delivery.propose — owner-scoped proposal only; no sending or approval.
- discord.delivery.status — read the outbox and delivery states.
- discord.messages.search_live — bounded, read-only search of the latest 100 messages in one allowlisted channel.
- memory.timeline.reconcile — merge archived captures with the latest 100 live messages from one allowlisted channel.
- memory.export — produce a bounded JSON, CSV or Markdown history export.

## Additional owner-facing features
1. **Immutable execution snapshots:** file and whole-workspace SHA-256 hashes bind each run approval to the exact source set. Any change invalidates the approval.
2. **Sandbox diagnostics:** the Code tab reports whether Python isolation is available and why it is disabled on unsupported hosts.
3. **Hard execution budgets and artifact handoff:** Python runs have bounded memory, CPU, process count, wall time, file size, descriptors and temporary storage; generated files become separate owner-approved proposals, and no host home directory or network is exposed.
4. **Execution audit and recovery:** proposals, approvals, rejections, failures and interrupted runs are recorded; expired or interrupted approvals never silently resume.
5. **Persistent Delivery Outbox:** proposals and approved deliveries survive Aster restarts, with explicit states instead of disappearing queued work.
6. **Delivery control:** owners can cancel or reschedule approved messages before they are sent.
7. **Duplicate protection:** idempotency keys reject conflicting reuse and collapse repeated submissions into one proposal.
8. **Delivery receipts:** confirmed sends expose the Discord message ID, direct message URL, send timestamp and schedule delay.
9. **Uncertain-send quarantine:** if a network failure or restart makes delivery ambiguous, Aster marks it unknown and never blindly retries.
10. **Historian search and portability:** live-channel search, JSON/CSV/Markdown exports, archive/live reconciliation counts and explicit coverage/interruption reports help distinguish known history from gaps.

## Validation and release
- Run npm run check and npm test.
- Build Android with the signed release workflow; versionName 1.3.4.3, versionCode 75.
- Build Windows Companion with version 1.3.4.3.
- Tag v1.3.4.3 only after checks pass. Android signing secrets remain required by the release workflow.
