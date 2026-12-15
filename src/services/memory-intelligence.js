'use strict';
const SNOWFLAKE = /^\d{17,20}$/;
const SECRET_PATTERN = /\b(password|passcode|api[ _-]?key|access[ _-]?token|bot[ _-]?token|recovery[ _-]?code|seed[ _-]?phrase|private[ _-]?key)\b/i;
function extractExplicitMemoryCandidate(value) {
  const content = String(value || '').trim().replace(/^<@!?\d+>\s*/, '');
  const patterns = [
    { kind: 'note', pattern: /^(?:aster[, :\-]+)?(?:please\s+)?remember(?:\s+that)?\s+(.+)$/i },
    { kind: 'note', pattern: /^(?:aster[, :\-]+)?keep\s+in\s+mind(?:\s+that)?\s+(.+)$/i },
    { kind: 'note', pattern: /^(?:aster[, :\-]+)?(?:save|store)\s+(?:this|that)\s+(?:to\s+memory)?\s*[:,-]\s*(.+)$/i },
    { kind: 'preference', pattern: /^(?:aster[, :\-]+)?my\s+preference(?:\s+is)?\s*[:,-]?\s+(.+)$/i }
  ];
  for (const item of patterns) {
    const match = content.match(item.pattern);
    if (!match) continue;
    const text = String(match[1] || '').trim().replace(/\s+/g, ' ');
    if (text.length < 8 || text.length > 1000) return { rejected: 'length' };
    if (SECRET_PATTERN.test(text)) return { rejected: 'sensitive-credential' };
    return { kind: item.kind, text };
  }
  return null;
}
function createMemoryIntelligence({ memoryStore, memoryWorkspace, ownerUserIds = [], allowedGuildIds = [], now = () => new Date() } = {}) {
  if (!memoryStore || !memoryWorkspace) throw new TypeError('Memory store and workspace are required.');
  const owners = new Set(ownerUserIds.map(String)), guilds = new Set(allowedGuildIds.map(String));
  const statsKey = 'memory-intelligence-stats';
  function updateStats(actorId, key) {
    const current = memoryStore.getSetting(statsKey) || {};
    const next = { queued: Number(current.queued || 0), rejectedSensitive: Number(current.rejectedSensitive || 0), duplicates: Number(current.duplicates || 0) };
    next[key] = Number(next[key] || 0) + 1;
    next.updatedAt = now().toISOString();
    memoryStore.setSetting(statsKey, next, actorId);
    return next;
  }
  function observeMessage(message) {
    const authorId = String(message?.author?.id || '');
    if (!owners.has(authorId) || message?.author?.bot || message?.webhookId) return { status: 'ignored', reason: 'not-owner-authored' };
    const guildId = String(message?.guildId || message?.guild?.id || '');
    const isDm = !guildId && Number(message?.channel?.type) === 1;
    if (!guildId && !isDm) return { status: 'ignored', reason: 'not-a-private-dm' };
    const extracted = extractExplicitMemoryCandidate(message?.content);
    if (!extracted) return { status: 'ignored', reason: 'no-explicit-memory-cue' };
    if (extracted.rejected) {
      if (extracted.rejected === 'sensitive-credential') updateStats(authorId, 'rejectedSensitive');
      return { status: 'rejected', reason: extracted.rejected };
    }
    const messageId = String(message?.id || ''), channelId = String(message?.channelId || message?.channel?.id || '');
    if (!SNOWFLAKE.test(messageId) || !SNOWFLAKE.test(channelId)) return { status: 'ignored', reason: 'invalid-source' };
    const queue = memoryWorkspace.getQueue(authorId);
    if (queue.some(item => item?.payload?.sourceMessageId === messageId)) {
      updateStats(authorId, 'duplicates');
      return { status: 'duplicate', reason: 'source-already-queued' };
    }
    const titleText = extracted.text.replace(/[\r\n]+/g, ' ').slice(0, 100);
    const createdAt = message?.createdAt?.toISOString?.() || (message?.createdTimestamp ? new Date(message.createdTimestamp).toISOString() : now().toISOString());
    const sourceUrl = guildId ? 'https://discord.com/channels/' + guildId + '/' + channelId + '/' + messageId : null;
    const payload = {
      scope: guildId ? 'server' : 'user', ...(guildId ? { guildId } : {}),
      title: (extracted.kind === 'preference' ? 'Owner preference: ' : 'Owner note: ') + titleText,
      type: extracted.kind, tags: ['explicit-memory-cue', 'owner-authored', 'autonomously-saved'],
      source: 'explicit-owner-discord-memory-cue', confidence: 'reported',
      body: [
        extracted.text, '', 'Provenance:', 'Author ID: ' + authorId, 'Message ID: ' + messageId,
        'Channel ID: ' + channelId, 'Created at: ' + createdAt,
        sourceUrl ? 'Discord source: ' + sourceUrl : 'Source: authorised private DM'
      ].join('\n'),
      sourceMessageId: messageId, sourceChannelId: channelId, sourceCreatedAt: createdAt, sourceUrl
    };
    let proposal;
    try { proposal = memoryWorkspace.propose({ action: 'create', payload }, authorId); }
    catch (error) {
      if (/server Aster has joined/i.test(String(error?.message || ''))) return { status: 'ignored', reason: 'server-not-joined' };
      throw error;
    }
    updateStats(authorId, 'queued');
    return { status: 'saved', proposalId: proposal.id, recordId: proposal.result?.id || null, scope: payload.scope, guildId: guildId || null, sourceMessageId: messageId };
  }
  function getStatus() {
    const stats = memoryStore.getSetting(statsKey) || {}, queue = memoryStore.getSetting('workspace-review-queue') || [];
    return {
      enabled: true, mode: 'deterministic-explicit-cues', automaticPromotion: true, modelCalls: false,
      pendingReview: queue.filter(item => item.status === 'pending' && item.payload?.tags?.includes('explicit-memory-cue')).length,
      queued: Number(stats.queued || 0), rejectedSensitive: Number(stats.rejectedSensitive || 0),
      duplicates: Number(stats.duplicates || 0), updatedAt: stats.updatedAt || null
    };
  }
  return Object.freeze({ observeMessage, getStatus });
}
module.exports = { createMemoryIntelligence, extractExplicitMemoryCandidate };
