'use strict';
const validId = value => /^\d{17,20}$/.test(String(value || ''));
function createHistorian({ memoryStore, allowedGuildIds = [], getJoinedGuildIds = null } = {}) {
  if (!memoryStore) throw new TypeError('A Memory store is required.');
  const guilds = new Set(allowedGuildIds.map(String));
  const isJoinedGuild = id => typeof getJoinedGuildIds === 'function' ? new Set(getJoinedGuildIds().map(String)).has(String(id)) : guilds.has(String(id));
  function requireGuild(guildId) {
    const id = String(guildId || '');
    if (!validId(id) || !isJoinedGuild(id)) throw new Error('Historian access requires a server Aster has joined.');
    return id;
  }
  function parseBound(value, name) {
    if (value == null || value === '') return null;
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) throw new Error(name + ' must be a valid ISO date-time.');
    return date.getTime();
  }
  function gatewayInterruptions(guildId) {
    const events = memoryStore.getEventHistory({ guildId, limit: 500 })
      .filter(event => ['gateway.disconnected', 'gateway.process-stopped', 'gateway.unclean-restart', 'gateway.resumed', 'gateway.connected'].includes(event.type))
      .map(event => ({ type: event.type, at: event.observedAt || event.recordedAt, payload: event.payload || {} }))
      .filter(event => Number.isFinite(Date.parse(event.at)))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const interruptions = [];
    let open = null;
    for (const event of events) {
      if (event.type === 'gateway.unclean-restart') {
        interruptions.push({
          from: event.payload.previousLastSeenAt || null, to: event.at, durationMs: null,
          recovery: 'unclean-process-restart', replayedEvents: null, possibleGap: true,
          certainty: 'The previous process has no clean shutdown marker. The exact offline start time is unknown.'
        });
      } else if (event.type === 'gateway.disconnected' || event.type === 'gateway.process-stopped') {
        if (!open) open = { from: event.at, shardId: event.payload.shardId ?? null, code: event.payload.code ?? null };
      } else if (open && (event.type === 'gateway.resumed' || event.type === 'gateway.connected')) {
        const resumed = event.type === 'gateway.resumed';
        interruptions.push({
          from: open.from, to: event.at,
          durationMs: Math.max(0, Date.parse(event.at) - Date.parse(open.from)),
          recovery: resumed ? 'gateway-resumed' : 'new-session-connected',
          replayedEvents: resumed && Number.isFinite(Number(event.payload.replayedEvents)) ? Number(event.payload.replayedEvents) : null,
          possibleGap: !resumed,
          certainty: resumed ? 'Discord reported a resumed session; missing events are not independently verified.' : 'A new session connected; messages during the interruption may be absent.'
        });
        open = null;
      }
    }
    if (open) interruptions.push({
      from: open.from, to: null, durationMs: Math.max(0, Date.now() - Date.parse(open.from)),
      recovery: 'still-disconnected', replayedEvents: null, possibleGap: true,
      certainty: 'No later Gateway recovery event has been recorded.'
    });
    return interruptions;
  }

  function timeline({ guildId, channelId = null, after = null, before = null, limit = 100, direction = 'desc' } = {}) {
    const id = requireGuild(guildId);
    if (channelId && !validId(channelId)) throw new Error('channelId must be a valid Discord ID.');
    if (!['asc', 'desc'].includes(direction)) throw new Error('direction must be asc or desc.');
    const afterMs = parseBound(after, 'after'), beforeMs = parseBound(before, 'before');
    if (afterMs != null && beforeMs != null && afterMs > beforeMs) throw new Error('after must not be later than before.');
    const events = memoryStore.getEventHistory({ guildId: id, limit: 500 }).filter(event => {
      const payload = event.payload || {};
      if (channelId && ![payload.channelId, payload.threadId, payload.parentId].map(String).includes(String(channelId))) return false;
      const time = Date.parse(event.observedAt || event.recordedAt || '');
      return Number.isFinite(time) && (afterMs == null || time >= afterMs) && (beforeMs == null || time <= beforeMs);
    }).map(event => ({ kind: 'event', id: event.id, at: event.observedAt || event.recordedAt, recordedAt: event.recordedAt, type: event.type, source: event.source, payload: event.payload }));
    const messages = memoryStore.getMessageHistory({ guildId: id, channelId: channelId || null, limit: 500 }).map(message => {
      const action = String(message.action || '');
      const eventAt = action === 'create' || action === 'startup-backfill'
        ? (message.createdAt || message.recordedAt)
        : action === 'edit' ? (message.editedAt || message.recordedAt) : message.recordedAt;
      return { message, eventAt };
    }).filter(({ eventAt }) => {
      const time = Date.parse(eventAt || '');
      return Number.isFinite(time) && (afterMs == null || time >= afterMs) && (beforeMs == null || time <= beforeMs);
    }).map(({ message, eventAt }) => ({
      kind: 'message-revision', id: message.id, at: eventAt, recordedAt: message.recordedAt,
      createdAt: message.createdAt || null, editedAt: message.editedAt || null,
      type: 'message.' + message.action,
      messageId: message.messageId, channelId: message.channelId, author: message.author || null,
      content: message.content || null, attachments: message.attachments || [], embeds: message.embeds || [],
      reference: message.reference || null, contentIncludedInDeleteEvent: Boolean(message.contentIncludedInDeleteEvent)
    }));
    const entries = [...events, ...messages].sort((a, b) => {
      const delta = Date.parse(a.at) - Date.parse(b.at);
      if (delta !== 0) return direction === 'asc' ? delta : -delta;
      const tieOrder = item => item.kind === 'event' ? -1 : ({ 'message.create': 0, 'message.startup-backfill': 0, 'message.edit': 1, 'message.delete': 2, 'message.bulk-delete': 3 }[item.type] ?? 4);
      return direction === 'asc' ? tieOrder(a) - tieOrder(b) : tieOrder(b) - tieOrder(a);
    });
    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 100));
    const stats = memoryStore.getHistorianStats(id);
    return {
      guildId: id, channelId: channelId || null, direction,
      entries: entries.slice(0, safeLimit), returned: Math.min(entries.length, safeLimit),
      sampled: stats.events.total > 500 || stats.messages.revisions > 500, sampleLimitPerSource: 500,
      gatewayInterruptions: gatewayInterruptions(id),
      coverageNote: 'This is the history Aster actually captured plus any explicitly requested live reconciliation. Gateway interruptions, missing intents, inaccessible channels and Discord deletion payloads can leave gaps; missing content is never reconstructed.'
    };
  }
  function reconcile({ guildId, channelId, liveMessages = [], after = null, before = null, limit = 200 } = {}) {
    const id = requireGuild(guildId);
    if (!validId(channelId)) throw new Error('A valid channelId is required for live reconciliation.');
    if (!Array.isArray(liveMessages) || liveMessages.length > 100) throw new Error('Live reconciliation accepts at most 100 fetched Discord messages.');
    const archived = timeline({ guildId: id, channelId, after, before, limit: 200, direction: 'desc' });
    const archivedMessages = archived.entries.filter(entry => entry.kind === 'message-revision');
    const byMessage = new Map();
    for (const entry of archivedMessages) {
      const list = byMessage.get(String(entry.messageId)) || [];
      list.push(entry);
      byMessage.set(String(entry.messageId), list);
    }
    const liveEntries = [];
    const confirmed = [];
    const fetchedAt = new Date().toISOString();
    for (const message of liveMessages) {
      const messageId = String(message?.id || '');
      if (!/^\d{17,20}$/.test(messageId)) continue;
      const createdAt = message.createdAt instanceof Date ? message.createdAt.toISOString() : (message.createdAt ? new Date(message.createdAt).toISOString() : null);
      const editedAt = message.editedAt instanceof Date ? message.editedAt.toISOString() : (message.editedAt ? new Date(message.editedAt).toISOString() : null);
      const at = editedAt || createdAt;
      if (!at || !Number.isFinite(Date.parse(at))) continue;
      if ((after && Date.parse(at) < Date.parse(after)) || (before && Date.parse(at) > Date.parse(before))) continue;
      const existing = byMessage.get(messageId) || [];
      const content = typeof message.content === 'string' ? message.content : '';
      const latest = existing.slice().sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
      if (latest) {
        if (String(latest.content || '') === content) {
          latest.liveConfirmed = true;
          latest.liveFetchedAt = fetchedAt;
          confirmed.push(messageId);
          continue;
        }
        liveEntries.push({
          kind: 'live-reconciliation', id: 'live-' + messageId + '-' + Date.parse(at), at,
          type: 'message.live-current', messageId, channelId: String(message.channelId || channelId),
          author: message.author ? { id: String(message.author.id || ''), username: String(message.author.username || ''), bot: Boolean(message.author.bot) } : null,
          content: content || null, attachments: Array.isArray(message.attachments) ? message.attachments : [],
          embeds: Array.isArray(message.embeds) ? message.embeds : [], reference: message.reference || null,
          source: 'discord-live', fetchedAt, supersedesArchive: true
        });
      } else {
        liveEntries.push({
          kind: 'live-message', id: 'live-' + messageId, at, type: 'message.live',
          messageId, channelId: String(message.channelId || channelId),
          author: message.author ? { id: String(message.author.id || ''), username: String(message.author.username || ''), bot: Boolean(message.author.bot) } : null,
          content: content || null, attachments: Array.isArray(message.attachments) ? message.attachments : [],
          embeds: Array.isArray(message.embeds) ? message.embeds : [], reference: message.reference || null,
          source: 'discord-live', fetchedAt
        });
      }
    }
    const entries = [...archived.entries, ...liveEntries].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 200));
    return {
      guildId: id, channelId, reconciledAt: fetchedAt,
      entries: entries.slice(-safeLimit), returned: Math.min(entries.length, safeLimit),
      archiveEntries: archived.entries.length, liveFetched: liveMessages.length,
      liveOnly: liveEntries.length, liveConfirmed: confirmed.length,
      gatewayInterruptions: archived.gatewayInterruptions,
      coverageNote: 'Archived captures and current Discord messages are merged by event time and deduplicated by message ID. Live history is limited to the messages Discord returned for this request; it cannot restore deleted messages or content from inaccessible periods.',
      limitations: ['Only the latest 100 messages are fetched from Discord per reconciliation.', 'Discord live history exposes current message state, not every prior edit or deleted message.', 'A Gateway interruption is a possible gap, not proof that messages were missed.']
    };
  }

  function exportTimeline({ guildId, channelId = null, format = 'json', limit = 200 } = {}) {
    const data = timeline({ guildId, channelId, limit, direction: 'asc' });
    const selected = String(format || 'json').toLowerCase();
    if (selected === 'json') return { filename: 'aster-history-' + guildId + '.json', contentType: 'application/json; charset=utf-8', content: JSON.stringify(data, null, 2) };
    const columns = ['at', 'kind', 'type', 'channelId', 'messageId', 'author', 'content', 'source'];
    const rows = data.entries.map(entry => ({
      at: entry.at, kind: entry.kind, type: entry.type, channelId: entry.channelId || '',
      messageId: entry.messageId || '', author: entry.author?.username || '',
      content: entry.content || '', source: entry.source || ''
    }));
    if (selected === 'csv') {
      const cell = value => '"' + String(value ?? '').replace(/"/g, '""').replace(/[\r\n]+/g, ' ') + '"';
      return { filename: 'aster-history-' + guildId + '.csv', contentType: 'text/csv; charset=utf-8', content: [columns.join(','), ...rows.map(row => columns.map(key => cell(row[key])).join(','))].join('\n') };
    }
    if (selected === 'markdown' || selected === 'md') {
      const lines = ['# Aster server history', '', data.coverageNote, '', '| Time | Type | Author | Message |', '|---|---|---|---|'];
      for (const row of rows) lines.push('| ' + [row.at, row.type, row.author, row.content].map(value => String(value).replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ')).join(' | ') + ' |');
      return { filename: 'aster-history-' + guildId + '.md', contentType: 'text/markdown; charset=utf-8', content: lines.join('\n') };
    }
    throw new Error('Export format must be json, csv or markdown.');
  }

  function coverage({ guildId } = {}) {
    const id = requireGuild(guildId);
    return {
      ...memoryStore.getHistorianStats(id), guildId: id,
      limits: {
        gatewayOnly: true,
        gatewayInterruptions: gatewayInterruptions(id),
        startupBackfill: 'At most 25 recent messages from each of at most 50 ordinary text/announcement channels.',
        messageContentIntent: 'Required for message text capture.',
        guildMembersIntent: 'Required for member lifecycle events.',
        auditLogPermission: 'Required for audit-log actor attribution.',
        deletedContent: 'Delete events usually provide IDs only. Content is retained only if Aster captured it before deletion or Discord supplied it in a cached message object.',
        attachments: 'Metadata and URLs are recorded; files are not downloaded or archived.'
      }
    };
  }
  return Object.freeze({ timeline, reconcile, exportTimeline, coverage });
}
module.exports = { createHistorian };
