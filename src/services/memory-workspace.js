'use strict';

const { randomUUID } = require('node:crypto');

function createMemoryWorkspace({ memoryStore, ownerUserIds = [], allowedGuildIds = [] } = {}) {
  if (!memoryStore) throw new TypeError('A Memory store is required.');
  const owners = new Set(ownerUserIds.map(String));
  const guilds = new Set(allowedGuildIds.map(String));
  const requireOwner = (actorId) => {
    if (!actorId || !owners.has(String(actorId))) throw new Error('Memory Workspace requires an authenticated Aster owner.');
    return String(actorId);
  };
  const validSnowflake = (value) => /^\d{17,20}$/.test(String(value || ''));
  const scopeFilter = (scope, actorId, guildId) => {
    if (scope === 'server') {
      const id = String(guildId || '');
      if (!validSnowflake(id) || !guilds.has(id)) throw new Error('Choose an allowlisted server.');
      return { scope: 'server', guildId: id };
    }
    if (scope === 'user') return { scope: 'user', userId: requireOwner(actorId) };
    if (scope === 'misc') return { scope: 'misc' };
    throw new Error('Choose a valid Memory scope.');
  };
  const canSee = (record, actorId) => {
    if (!record) return false;
    if (record.scope === 'server') return guilds.has(String(record.guildId));
    if (record.scope === 'user') return String(record.userId) === String(actorId) && owners.has(String(actorId));
    return record.scope === 'misc';
  };
  function list(input = {}, actorId) {
    requireOwner(actorId);
    const filter = scopeFilter(String(input.scope || 'misc'), actorId, input.guildId);
    const limit = Math.max(1, Math.min(200, Number(input.limit) || 50));
    const offset = Math.max(0, Math.min(10000, Number(input.offset) || 0));
    const query = String(input.query || '').trim().slice(0, 200);
    const status = input.status === 'archived' ? 'archived' : 'active';
    let rows = query && status === 'active'
      ? memoryStore.search(query, { ...filter, type: input.type || undefined, tags: Array.isArray(input.tags) ? input.tags.slice(0, 20) : undefined, limit: 50 })
      : memoryStore.listRecords({ ...filter, status, limit: 500 });
    if (input.type) rows = rows.filter((row) => row.type === String(input.type));
    if (Array.isArray(input.tags) && input.tags.length) rows = rows.filter((row) => input.tags.every((tag) => row.tags.includes(String(tag))));
    const total = rows.length;
    const records = rows.slice(offset, offset + limit).map((row) => {
      const full = memoryStore.getRecord(row.id, { ...filter, includeArchived: status === 'archived' });
      if (!full || !canSee(full, actorId)) return null;
      return { ...full, excerpt: String(full.body || '').replace(/\s+/g, ' ').trim().slice(0, 240), body: undefined };
    }).filter(Boolean);
    return { scope: filter, records, total, offset, limit, hasMore: offset + records.length < total };
  }
  function get(id, actorId) {
    requireOwner(actorId);
    const record = memoryStore.getRecord(id);
    if (!canSee(record, actorId)) return null;
    const related = (record.relatedIds || []).map((relatedId) => {
      const item = memoryStore.getRecord(relatedId);
      return canSee(item, actorId) ? { id: item.id, title: item.title, type: item.type, scope: item.scope } : null;
    }).filter(Boolean);
    const parent = record.parentId ? memoryStore.getRecord(record.parentId) : null;
    return { ...record, related, parent: canSee(parent, actorId) ? { id: parent.id, title: parent.title, type: parent.type } : null };
  }
  function create(input, actorId) {
    requireOwner(actorId);
    const filter = scopeFilter(String(input.scope || 'misc'), actorId, input.guildId);
    return memoryStore.createRecord({
      id: input.id, title: input.title, type: input.type, scope: filter.scope,
      guildId: filter.guildId, userId: filter.userId, parentId: input.parentId,
      tags: input.tags, source: 'owner-workspace', confidence: input.confidence,
      body: input.body
    }, actorId);
  }
  function update(id, patch, actorId) {
    requireOwner(actorId);
    const current = get(id, actorId);
    if (!current) throw new Error('Memory record not found in your authorised scope.');
    return memoryStore.updateRecord(id, {
      title: patch.title, type: patch.type, tags: patch.tags, body: patch.body
    }, actorId);
  }
  function archive(id, actorId) {
    requireOwner(actorId);
    if (!get(id, actorId)) throw new Error('Memory record not found in your authorised scope.');
    return memoryStore.archiveRecord(id, actorId);
  }
  function restore(id, actorId) {
    requireOwner(actorId);
    const history = memoryStore.getRecordHistory(id, 1);
    const latest = memoryStore.getRecord(id, { includeArchived: true });
    if (!latest && !history.length) throw new Error('Archived Memory record not found.');
    const snapshot = latest || history[0];
    if (!canSee(snapshot, actorId)) throw new Error('Memory record is outside your authorised scope.');
    return memoryStore.restoreRecord(id, actorId);
  }
  function link(id, relatedIds, actorId) {
    requireOwner(actorId);
    const current = get(id, actorId);
    if (!current) throw new Error('Memory record not found in your authorised scope.');
    for (const relatedId of relatedIds || []) if (!get(relatedId, actorId)) throw new Error('A related record is outside your authorised scope.');
    return memoryStore.linkRecords(id, relatedIds, actorId);
  }
  function history(id, actorId, limit = 50) {
    requireOwner(actorId);
    if (!get(id, actorId)) throw new Error('Memory record not found in your authorised scope.');
    return memoryStore.getRecordHistory(id, limit).filter((record) => canSee(record, actorId));
  }
  function propose(input, actorId) {
    requireOwner(actorId);
    const queue = memoryStore.getSetting('workspace-review-queue') || [];
    const proposal = {
      id: randomUUID(), action: String(input.action || ''),
      recordId: input.recordId ? String(input.recordId) : null,
      payload: input.payload && typeof input.payload === 'object' ? input.payload : {},
      createdAt: new Date().toISOString(), status: 'pending'
    };
    if (!['create', 'update', 'archive'].includes(proposal.action)) throw new Error('Unsupported Memory review action.');
    if (proposal.action !== 'create' && !get(proposal.recordId, actorId)) throw new Error('Target record is outside your authorised scope.');
    if (proposal.action === 'create') scopeFilter(String(proposal.payload.scope || 'misc'), actorId, proposal.payload.guildId);
    const next = [proposal, ...queue.filter((item) => item.status === 'pending')].slice(0, 100);
    memoryStore.setSetting('workspace-review-queue', next, actorId);
    return proposal;
  }
  function review(proposalId, decision, actorId) {
    requireOwner(actorId);
    const queue = memoryStore.getSetting('workspace-review-queue') || [];
    const proposal = queue.find((item) => item.id === proposalId && item.status === 'pending');
    if (!proposal) throw new Error('Pending Memory proposal not found.');
    let result = null;
    if (decision === 'approve') {
      if (proposal.action === 'create') result = create(proposal.payload, actorId);
      else if (proposal.action === 'update') result = update(proposal.recordId, proposal.payload, actorId);
      else if (proposal.action === 'archive') result = archive(proposal.recordId, actorId);
    } else if (decision !== 'reject') throw new Error('Decision must be approve or reject.');
    const updated = queue.map((item) => item.id === proposalId ? { ...item, status: decision === 'approve' ? 'approved' : 'rejected', reviewedAt: new Date().toISOString() } : item);
    memoryStore.setSetting('workspace-review-queue', updated.slice(0, 100), actorId);
    return { proposal: updated.find((item) => item.id === proposalId), result };
  }
  function getQueue(actorId) {
    requireOwner(actorId);
    return memoryStore.getSetting('workspace-review-queue') || [];
  }
  return Object.freeze({ list, get, create, update, archive, restore, link, history, propose, review, getQueue });
}

module.exports = { createMemoryWorkspace };
