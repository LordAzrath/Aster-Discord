# Aster privacy notice

This notice is for members of Discord servers Aster has joined and for the
owner running Aster. Aster is a personal, local-first bot: its data lives on
the owner's device, not in a hosted Aster service.

## What Aster archives

While Aster is online in a joined server it records, in a local SQLite
database (`Memory/aster-memory.sqlite`):

- Messages it can see, including edits and deletion markers. If a message is
  deleted while Aster can still see its content, that content may remain in
  the archive revisions.
- Server events (channels, roles, members joining/leaving, bans, reactions,
  threads, AutoMod actions, invites, webhooks metadata, and similar).
- Periodic server snapshots (channel/role/emoji/sticker structure).
- Curated Memory records the owner or Aster's AI create.
- Companion conversations and AI usage counts (timestamps, model, and the
  requesting user/server IDs used for quota accounting).

Presence/typing signals are short-lived, in-memory only, and never archived.
Discord tokens, provider keys and API credentials are never stored in Memory.

## External processing

If the owner enables AI (`AI_ENABLED=true` and
`AI_EXTERNAL_PROCESSING_ENABLED=true`), chat context — the addressed
message, recent conversation, and retrieved Memory records — is sent to
OpenRouter under the owner's key, using free models only. Non-owner
requesters' model context contains only their own user records and the
current server's records; owner (`misc`) Memory is never included.
If AI is disabled, no message content leaves the owner's device.

## Retention, opt-out and erasure

- Retention is owner-configured. By default archived material is kept until
  the owner sets a period (`ASTER_ARCHIVE_RETENTION_DAYS` or the archive
  policy API); nothing is deleted merely by upgrading Aster. When a period
  is set, messages, revisions, events and snapshots older than it are pruned
  at startup and on owner request.
- The owner can disable archiving per server or per channel, and can record
  a per-user opt-out that stops new capture of that user's messages and
  member profile. Ask the server owner/Aster owner to opt you out.
- The owner can erase archived material for one user, one server or one
  channel (`POST /api/v1/archive/erase`, owner Companion only, with an exact
  human-supplied confirmation). User erasure also removes that user's
  Memory records. Erasure is permanent and includes revisions and search
  indexes.
- Deleting a message in Discord does not by itself erase Aster's archive;
  use the opt-out/erasure route above.

## Authority boundaries

- Any member may talk to Aster in a joined server, but moderation, server
  structure, Memory management, Code and deliveries require the configured
  owner identity (or the owner's paired Muse gateway, locked to one server)
  plus the matching credential scope.
- A non-owner's requests are confined to the server they are speaking in.
- The owner has a panic stop that pauses passive activity, model calls,
  deliveries and autonomous writes while health/status stay available.

## Backups

Owner backups may include Memory, transcripts, `.env` and API credentials.
Keep backups private and encrypted where possible.
