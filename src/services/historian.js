'use strict';
const validId = value => /^\d{17,20}$/.test(String(value || ''));
function createHistorian({ memoryStore, allowedGuildIds = [] } = {}) {
  if (!memoryStore) throw new TypeError('A Memory store is required.');
  const guilds = new Set(allowedGuildIds.map(String));
  function requireGuild(guildId) {
    const id = String(guildId || '');
    if (!validId(id) || !guilds.has(id)) throw new Error('Historian access requires an allowlisted server.');
    return id;
  }
  function parseBound(value, name) {
    if (value == null || value === '') return null;
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) throw new Error(name + ' must be a valid ISO date-time.');
    return date.getTime();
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
      const time = Date.parse(event.recordedAt || event.observedAt || '');
      return Number.isFinite(time) && (afterMs == null || time >= afterMs) && (beforeMs == null || time <= beforeMs);
    }).map(event => ({ kind: 'event', id: event.id, at: event.recordedAt, type: event.type, source: event.source, payload: event.payload }));
    const messages = memoryStore.getMessageHistory({ guildId: id, channelId: channelId || null, limit: 500 }).filter(message => {
      const time = Date.parse(message.recordedAt || '');
      return Number.isFinite(time) && (afterMs == null || time >= afterMs) && (beforeMs == null || time <= beforeMs);
    }).map(message => ({
      kind: 'message-revision', id: message.id, at: message.recordedAt, type: 'message.' + message.action,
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
      coverageNote: 'This is the history Aster actually captured. Gateway disconnects, missing intents, inaccessible channels and Discord deletion payloads can leave gaps; missing content is never reconstructed.'
    };
  }
  function coverage({ guildId } = {}) {
    const id = requireGuild(guildId);
    return {
      ...memoryStore.getHistorianStats(id), guildId: id,
      limits: {
        gatewayOnly: true,
        startupBackfill: 'At most 25 recent messages from each of at most 50 ordinary text/announcement channels.',
        messageContentIntent: 'Required for message text capture.',
        guildMembersIntent: 'Required for member lifecycle events.',
        auditLogPermission: 'Required for audit-log actor attribution.',
        deletedContent: 'Delete events usually provide IDs only. Content is retained only if Aster captured it before deletion or Discord supplied it in a cached message object.',
        attachments: 'Metadata and URLs are recorded; files are not downloaded or archived.'
      }
    };
  }
  return Object.freeze({ timeline, coverage });
}
module.exports = { createHistorian };
