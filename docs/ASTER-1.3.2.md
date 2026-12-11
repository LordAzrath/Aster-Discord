# Aster 1.3.2 — MCP agent access and persistent Companion chat

## Summary

Aster 1.3.2 connects the model-driven agent to the same local MCP stdio server already used by compatible MCP clients, and makes Android Companion conversations persistent and browsable.

## Complete local MCP access

- The Aster agent starts an internal MCP client on demand and launches the existing local `src/mcp-server.js` process.
- It discovers the live MCP catalogue with `tools/list` and exposes the complete catalogue to tool-capable model roles. This includes the existing Discord explorer and metadata tools, enriched message/history reads, thread discovery, emoji/sticker inventory, Memory and Server Historian tools, capability/status tools, and every existing Discord write-proposal tool.
- `aster_list_tools` and `aster_execute_read_tool` remain available, so the model can inspect and use the registered local read-only tool registry as well.
- Specialist is routed for Discord, server, permissions, MCP, Memory/Historian and research requests. The tool-capable Fallback role retains the same safe MCP route when it is selected.
- The complete tool catalogue is also described in the agent's system instructions on each tool-capable request. Tool schemas come from the running MCP server rather than a separately maintained, incomplete list.
- The provider adapter accepts up to 50 tool definitions; the current MCP catalogue fits within that bound. Each response is still limited to three tool calls and the existing bounded model rounds.

### Security and execution

- The internal MCP client uses only the dedicated MCP credential with `read` and `propose` scopes. It never reads or receives the Companion approval credential or Discord bot token.
- All reads continue to enforce configured guild allowlists and Discord visibility/permissions.
- Discord write tools create pending, immutable, expiring proposals only. The owner must review and approve them in Aster Companion; deletion still requires its second confirmation.
- MCP cannot approve its own proposals. No direct Discord mutation, arbitrary shell, unrestricted filesystem, public MCP listener, or paid provider route has been added.
- The existing £0/free-only model policy, provider quotas and external-processing consent requirements are unchanged.

## Persistent Companion conversations

- Android Companion now stores its active conversation ID in app preferences instead of generating a new ID every time the Chat page is rebuilt.
- Returning to Chat or restarting the app reloads the same conversation from Aster.
- The Chat header has a conversation-history control for switching between saved conversations and a separate New conversation action.
- The authenticated Companion-only API exposes the owner's direct-chat conversation list and individual transcripts. MCP and REST credentials cannot read private Companion chat history.
- Aster stores transcripts locally in `data/agent-conversations.json`, using a private directory/file mode where supported. It is not cloud-synchronised.
- The archive is bounded to 100 conversations and 40 messages per conversation. When the cap is reached, the least recently updated conversation is evicted. No automatic time-based expiry is applied by default.
- The archive is stored under `data/`, not by replacing the SQLite Memory database or protected Core instructions. The existing updater's private-data backup/restore path covers `data/`.

## Platform versions

- Node package: 1.3.2
- Android Companion: 1.3.2, version code 55
- Windows Companion: 1.3.2

## Validation

CI must validate Node syntax/tests, MCP stdio protocol and tool execution, persistent conversation storage and authenticated history routes, Android debug/signed release builds, and Windows Companion build/package.
