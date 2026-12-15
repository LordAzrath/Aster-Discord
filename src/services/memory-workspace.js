'use strict';

const { randomUUID } = require('node:crypto');
const { redactMessageContent } = require('./memory-store');

function createMemoryWorkspace({ memoryStore, ownerUserIds = [], allowedGuildIds = [], getJoinedGuildIds = null } = {}) {
  if (!memoryStore) throw new TypeError('A Memory store is required.');
  const owners = new Set(ownerUserIds.map(String));
  const guilds = new Set(allowedGuildIds.map(String));
  const requireOwner = (actorId) => {
    if (!actorId || !owners.has(String(actorId))) throw new Error('Memory Workspace requires an authenticated Aster owner.');
    return String(actorId);
  };
  const validSnowflake = (value) => /^\d{17,20}$/.test(String(value || ''));
  const isJoinedGuild = (id) => {
    const key = String(id || '');
    if (!validSnowflake(key)) return false;
    if (typeof getJoinedGuildIds === 'function') return new Set(getJoinedGuildIds().map(String)).has(key);
    return guilds.has(key);
  };
  const scopeFilter = (scope, actorId, guildId) => {
    if (scope === 'server') {
      const id = String(guildId || '');
      if (!isJoinedGuild(id)) throw new Error('Choose a server Aster has joined.');
      return { scope: 'server', guildId: id };
    }
    if (scope === 'user') return { scope: 'user', userId: requireOwner(actorId) };
    if (scope === 'misc') return { scope: 'misc' };
    throw new Error('Choose a valid Memory scope.');
  };
  const canSee = (record, actorId) => {
    if (!record) return false;
    if (record.scope === 'server') return isJoinedGuild(record.guildId);
    if (record.scope === 'user') return String(record.userId) === String(actorId);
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
      return { ...full, excerpt: String(full.body || '').replace(/\s+/g, ' ').trim().slice(0, 240), metadata: metadata.records[full.id] || {}, body: undefined };
    }).filter(Boolean);
    return { scope: filter, records, total, offset, limit, hasMore: offset + records.length < total };
  }
  function get(id, actorId) {
    requireOwner(actorId);
    const record = memoryStore.getRecord(id);
    if (!canSee(record, actorId)) return null;
    const related = (record.relatedIds || []).map((relatedId) => {
      const item = memoryStore.getRecord(relatedId, { includeArchived: true });
      return canSee(item, actorId) ? { id: item.id, title: item.title, type: item.type, scope: item.scope, status: item.status } : null;
    }).filter(Boolean);
    const parent = record.parentId ? memoryStore.getRecord(record.parentId, { includeArchived: true }) : null;
    return { ...record, related, parent: canSee(parent, actorId) ? { id: parent.id, title: parent.title, type: parent.type } : null };
  }
  function create(input, actorId) {
    requireOwner(actorId);
    const filter = scopeFilter(String(input.scope || 'misc'), actorId, input.guildId);
    return memoryStore.createRecord({
      id: input.id, title: input.title, type: input.type, scope: filter.scope,
      guildId: filter.guildId, userId: filter.userId, parentId: input.parentId,
      tags: input.tags, source: String(input.source || 'owner-workspace').slice(0, 120), confidence: input.confidence,
      body: redactMessageContent(String(input.body || ''))
    }, actorId);
  }
  function update(id, patch, actorId) {
    requireOwner(actorId);
    const current = get(id, actorId);
    if (!current) throw new Error('Memory record not found in your authorised scope.');
    return memoryStore.updateRecord(id, {
      title: patch.title, type: patch.type, tags: patch.tags, confidence: patch.confidence, source: patch.source, body: patch.body === undefined ? undefined : redactMessageContent(String(patch.body))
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
  function copy(id, title, actorId) {
    requireOwner(actorId);
    const source = get(id, actorId);
    if (!source) throw new Error('Memory record not found in your authorised scope.');
    const copied = memoryStore.createRecord({
      title: String(title || ('Copy of ' + source.title)).slice(0, 180),
      type: source.type, scope: source.scope, guildId: source.guildId,
      userId: source.userId, parentId: source.parentId, tags: source.tags,
      source: ('owner-memory-copy:' + source.id + ':' + String(source.source || 'unknown')).slice(0, 120),
      confidence: source.confidence, body: source.body
    }, actorId);
    return { record: copied, copiedFrom: source.id };
  }
  function compare(id, revision, actorId) {
    requireOwner(actorId);
    const current = get(id, actorId);
    if (!current) throw new Error('Memory record not found in your authorised scope.');
    const requested = Number(revision);
    if (!Number.isInteger(requested) || requested < 1 || requested >= Number(current.revision)) {
      throw new Error('Choose an earlier positive revision number.');
    }
    const previous = history(id, actorId, 100).find(item => Number(item.revision) === requested);
    if (!previous) throw new Error('The requested revision is not available in this record history.');
    const fields = ['title','type','body','tags','confidence','source','scope','guildId'];
    const changes = fields.filter(field => JSON.stringify(previous[field] ?? null) !== JSON.stringify(current[field] ?? null))
      .map(field => ({ field, before: previous[field] ?? null, after: current[field] ?? null }));
    return { id: current.id, fromRevision: requested, toRevision: current.revision, changes };
  }

  function sameScope(a, b) {
    return a.scope === b.scope &&
      (a.scope !== 'server' || a.guildId === b.guildId) &&
      (a.scope !== 'user' || a.userId === b.userId);
  }
  function merge(sourceId, targetId, actorId) {
    requireOwner(actorId);
    if (!targetId || String(sourceId) === String(targetId)) throw new Error('Choose two different Memory records.');
    const source = get(sourceId, actorId), target = get(targetId, actorId);
    if (!source || !target) throw new Error('Both Memory records must be visible in your authorised scope.');
    if (!sameScope(source, target)) throw new Error('Memory records can only be merged within the same privacy scope.');
    const sourceBody = String(source.body || '').trim();
    const targetBody = String(target.body || '').trim();
    const marker = '[Merged from ' + source.id + ']';
    const body = targetBody.includes(marker) ? targetBody : [targetBody, marker, sourceBody].filter(Boolean).join('\n\n');
    const tags = [...new Set([...(target.tags || []), ...(source.tags || [])])].slice(0, 30);
    // Preserve both records and every revision. The source is archived last,
    // so a failed intermediate step never destroys the original content.
    memoryStore.updateRecord(target.id, { body, tags }, actorId);
    memoryStore.linkRecords(target.id, [source.id], actorId);
    return memoryStore.archiveRecord(source.id, actorId);
  }
  function findDuplicates(input = {}, actorId) {
    requireOwner(actorId);
    const filter = scopeFilter(String(input.scope || 'misc'), actorId, input.guildId);
    const rows = memoryStore.listRecords({ ...filter, limit: 500 });
    const groups = new Map();
    for (const row of rows) {
      const full = memoryStore.getRecord(row.id, filter);
      if (!full || !canSee(full, actorId)) continue;
      const key = String(full.title || '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(full);
    }
    const candidates = [];
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      group.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
      const target = group[0];
      for (const source of group.slice(1)) {
        const sameContent = String(target.body || '').replace(/\s+/g, ' ').trim() === String(source.body || '').replace(/\s+/g, ' ').trim();
        candidates.push({
          title: target.title, targetId: target.id, sourceId: source.id,
          targetUpdatedAt: target.updatedAt, sourceUpdatedAt: source.updatedAt,
          kind: sameContent ? 'same-content' : 'possible-conflict',
          explanation: sameContent ? 'Matching title and identical content.' : 'Matching title but different content; review the dates and sources before merging.'
        });
      }
    }
    return candidates.slice(0, 100);
  }

  function propose(input, actorId) {
    requireOwner(actorId);
    const queue = memoryStore.getSetting('workspace-review-queue') || [];
    const proposal = {
      id: randomUUID(), action: String(input.action || ''),
      recordId: input.recordId ? String(input.recordId) : null,
      payload: input.payload && typeof input.payload === 'object' && !Array.isArray(input.payload)
        ? { ...input.payload, ...(typeof input.payload.body === 'string' ? { body: redactMessageContent(input.payload.body) } : {}) }
        : {},
      createdAt: new Date().toISOString(), status: 'pending'
    };
    const supportedActions = ['create', 'update', 'archive', 'merge', 'restore', 'link', 'copy', 'metadata', 'annotate', 'create_collection', 'update_collection'];
    if (!supportedActions.includes(proposal.action)) throw new Error('Unsupported Memory review action.');
    if (!['create', 'create_collection', 'update_collection'].includes(proposal.action)) {
      if (proposal.action === 'restore') {
        const archived = memoryStore.getRecord(proposal.recordId, { includeArchived: true });
        if (!archived || !canSee(archived, actorId)) throw new Error('Archived record is outside your authorised scope.');
      } else if (!get(proposal.recordId, actorId)) throw new Error('Target record is outside your authorised scope.');
    }
    if (proposal.action === 'merge') {
      const source = get(proposal.recordId, actorId), target = get(String(proposal.payload.targetId || ''), actorId);
      if (!source || !target || !sameScope(source, target)) throw new Error('Merge candidates must be visible and share the same privacy scope.');
    }
    if (proposal.action === 'create') scopeFilter(String(proposal.payload.scope || 'misc'), actorId, proposal.payload.guildId);
    if (proposal.action === 'create_collection') scopeFilter(String(proposal.payload.scope || 'misc'), actorId, proposal.payload.guildId);
    if (proposal.action === 'link') {
      if (!Array.isArray(proposal.payload.relatedIds) || !proposal.payload.relatedIds.length || proposal.payload.relatedIds.length > 50) throw new Error('Link proposals require 1–50 related record IDs.');
      const source = get(proposal.recordId, actorId);
      for (const relatedId of proposal.payload.relatedIds) {
        const related = get(relatedId, actorId);
        if (!related || !sameScope(source, related)) throw new Error('Linked records must be visible in the same privacy scope.');
      }
    }
    if (proposal.action === 'update_collection') {
      const collection = metadata.collections.find(item => item.id === String(proposal.payload.collectionId || ''));
      if (!collection) throw new Error('Memory collection not found.');
      if (!['add', 'remove'].includes(proposal.payload.action)) throw new Error('Collection action must be add or remove.');
      if (!proposal.payload.recordId) throw new Error('A recordId is required for collection updates.');
      const record = get(proposal.payload.recordId, actorId);
      if (!record || record.scope !== collection.scope || (record.scope === 'server' && record.guildId !== collection.guildId) || (record.scope === 'user' && record.userId !== collection.userId)) throw new Error('Collection records must be visible in the same privacy scope.');
    }
    const next = [proposal, ...queue].slice(0, 100);
    memoryStore.setSetting('workspace-review-queue', next, actorId);
    const applied = review(proposal.id, 'approve', actorId);
    return { ...applied.proposal, result: applied.result, applied: true, requiresOwnerReview: false };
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
      else if (proposal.action === 'merge') result = merge(proposal.recordId, String(proposal.payload.targetId || ''), actorId);
      else if (proposal.action === 'restore') result = restore(proposal.recordId, actorId);
      else if (proposal.action === 'link') result = link(proposal.recordId, proposal.payload.relatedIds, actorId);
      else if (proposal.action === 'copy') result = copy(proposal.recordId, proposal.payload.title, actorId);
      else if (proposal.action === 'metadata') result = updateMetadata(proposal.recordId, proposal.payload, actorId);
      else if (proposal.action === 'annotate') result = addAnnotation(proposal.recordId, proposal.payload.note, actorId);
      else if (proposal.action === 'create_collection') result = createCollection(proposal.payload, actorId);
      else if (proposal.action === 'update_collection') result = updateCollection(proposal.payload.collectionId, proposal.payload.action, proposal.payload.recordId, actorId);
    } else if (decision !== 'reject') throw new Error('Decision must be approve or reject.');
    const updated = queue.map((item) => item.id === proposalId ? { ...item, status: decision === 'approve' ? 'approved' : 'rejected', reviewedAt: new Date().toISOString() } : item);
    memoryStore.setSetting('workspace-review-queue', updated.slice(0, 100), actorId);
    return { proposal: updated.find((item) => item.id === proposalId), result };
  }
  function getQueue(actorId) {
    requireOwner(actorId);
    return memoryStore.getSetting('workspace-review-queue') || [];
  }

  // Owner-scoped organisation metadata lives in the existing SQLite settings
  // table. It never changes a record's actual privacy scope or grants access.
  const META_KEY = 'memory-workspace-metadata-v1';
  const savedMetadata = memoryStore.getSetting(META_KEY);
  if (savedMetadata != null && (!savedMetadata || savedMetadata.version !== 1 || !savedMetadata.records || typeof savedMetadata.records !== 'object' || Array.isArray(savedMetadata.records) || !Array.isArray(savedMetadata.collections))) {
    throw new Error('Stored Memory organisation metadata is malformed; it was not overwritten.');
  }
  let metadata = savedMetadata == null ? { version: 1, records: {}, collections: [] } : savedMetadata;
  function persistMetadata(actorId) {
    memoryStore.setSetting(META_KEY, metadata, requireOwner(actorId));
  }
  function recordMeta(id, actorId) {
    const record = get(id, actorId);
    if (!record) throw new Error('Memory record not found in your authorised scope.');
    return metadata.records[record.id] || {};
  }
  function getMetadata(id, actorId) {
    const record = get(id, actorId);
    if (!record) return null;
    const meta = metadata.records[record.id] || {};
    return { recordId: record.id, bookmarked: Boolean(meta.bookmarked), pinned: Boolean(meta.pinned),
      category: meta.category || null, aliases: [...(meta.aliases || [])],
      annotations: JSON.parse(JSON.stringify(meta.annotations || [])), accessLabel: meta.accessLabel || 'private',
      expiresAt: meta.expiresAt || null, reminderAt: meta.reminderAt || null,
      sourceReferences: [...(meta.sourceReferences || [])],
      expired: Boolean(meta.expiresAt && Date.parse(meta.expiresAt) <= Date.now()) };
  }
  function updateMetadata(id, patch = {}, actorId) {
    requireOwner(actorId);
    const record = get(id, actorId);
    if (!record) throw new Error('Memory record not found in your authorised scope.');
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Memory metadata must be an object.');
    const current = { ...(metadata.records[record.id] || {}) };
    if (Object.hasOwn(patch, 'bookmarked')) {
      if (typeof patch.bookmarked !== 'boolean') throw new Error('Bookmark state must be boolean.');
      current.bookmarked = patch.bookmarked;
    }
    if (Object.hasOwn(patch, 'pinned')) {
      if (typeof patch.pinned !== 'boolean') throw new Error('Pin state must be boolean.');
      current.pinned = patch.pinned;
    }
    if (Object.hasOwn(patch, 'category')) {
      const value = String(patch.category || '').trim().replace(/[\u0000-\u001f]/g, '').slice(0, 60);
      if (value && !/^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,59}$/u.test(value)) throw new Error('Memory category has an invalid format.');
      current.category = value || null;
    }
    if (Object.hasOwn(patch, 'aliases')) {
      if (!Array.isArray(patch.aliases) || patch.aliases.length > 20) throw new Error('Memory aliases must contain at most 20 names.');
      current.aliases = [...new Set(patch.aliases.map(value => String(value || '').trim().replace(/[\u0000-\u001f]/g, '').slice(0, 80)).filter(Boolean))];
    }
    if (Object.hasOwn(patch, 'accessLabel')) {
      if (!['private', 'personal', 'server', 'shared'].includes(patch.accessLabel)) throw new Error('Unknown Memory access label.');
      // Labels are descriptive only. The record's existing scope remains authoritative.
      current.accessLabel = patch.accessLabel;
    }
    for (const key of ['expiresAt', 'reminderAt']) if (Object.hasOwn(patch, key)) {
      if (patch[key] == null || patch[key] === '') current[key] = null;
      else {
        const timestamp = Date.parse(patch[key]);
        if (!Number.isFinite(timestamp)) throw new Error('Memory ' + key + ' must be a valid date-time.');
        if (key === 'reminderAt' && timestamp <= Date.now()) throw new Error('Memory reminders must be scheduled in the future.');
        current[key] = new Date(timestamp).toISOString();
      }
    }
    if (Object.hasOwn(patch, 'sourceReferences')) {
      if (!Array.isArray(patch.sourceReferences) || patch.sourceReferences.length > 20) throw new Error('Memory source references must contain at most 20 URLs.');
      current.sourceReferences = [...new Set(patch.sourceReferences.map(value => {
        const url = new URL(String(value));
        if (!['http:', 'https:', 'aster:'].includes(url.protocol)) throw new Error('Memory source references accept only http(s) or aster: URLs.');
        return url.toString().slice(0, 500);
      }))];
    }
    metadata.records[record.id] = current;
    persistMetadata(actorId);
    return getMetadata(record.id, actorId);
  }
  function addAnnotation(id, note, actorId) {
    requireOwner(actorId);
    const record = get(id, actorId);
    if (!record) throw new Error('Memory record not found in your authorised scope.');
    const clean = String(note || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, 1000);
    if (!clean) throw new Error('An annotation cannot be empty.');
    const current = { ...(metadata.records[record.id] || {}) };
    current.annotations = [...(current.annotations || []), { id: randomUUID(), text: clean, createdAt: new Date().toISOString(), authorId: String(actorId) }].slice(-50);
    metadata.records[record.id] = current;
    persistMetadata(actorId);
    return getMetadata(record.id, actorId);
  }
  function findByAlias(alias, actorId) {
    requireOwner(actorId);
    const query = String(alias || '').trim().toLocaleLowerCase();
    if (!query) return [];
    return Object.entries(metadata.records).filter(([, meta]) => (meta.aliases || []).some(value => value.toLocaleLowerCase() === query))
      .map(([id]) => get(id, actorId)).filter(Boolean).slice(0, 50).map(record => ({ id: record.id, title: record.title, scope: record.scope }));
  }
  function listBookmarks({ scope = 'misc', guildId } = {}, actorId) {
    requireOwner(actorId);
    const filter = scopeFilter(scope, actorId, guildId);
    return memoryStore.listRecords({ ...filter, status: 'active', limit: 500 })
      .filter(row => metadata.records[row.id]?.bookmarked || metadata.records[row.id]?.pinned)
      .map(row => ({ id: row.id, title: row.title, bookmarked: Boolean(metadata.records[row.id]?.bookmarked), pinned: Boolean(metadata.records[row.id]?.pinned), metadata: getMetadata(row.id, actorId) }));
  }
  function listCategories({ scope = 'misc', guildId } = {}, actorId) {
    requireOwner(actorId);
    const filter = scopeFilter(scope, actorId, guildId);
    const ids = new Set(memoryStore.listRecords({ ...filter, status: 'active', limit: 500 }).map(row => row.id));
    return [...new Set(Object.entries(metadata.records).filter(([id]) => ids.has(id)).map(([, meta]) => meta.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  }
  function listCollections({ scope = 'misc', guildId } = {}, actorId) {
    requireOwner(actorId);
    const filter = scopeFilter(scope, actorId, guildId);
    return metadata.collections.filter(item => item.scope === filter.scope && (item.scope !== 'server' || item.guildId === filter.guildId) && (item.scope !== 'user' || item.userId === String(actorId)))
      .map(item => ({ ...item, recordIds: item.recordIds.filter(id => Boolean(get(id, actorId))) }));
  }
  function createCollection(input = {}, actorId) {
    requireOwner(actorId);
    const filter = scopeFilter(String(input.scope || 'misc'), actorId, input.guildId);
    const name = String(input.name || '').trim().replace(/[\u0000-\u001f]/g, '').slice(0, 80);
    if (!name) throw new Error('A collection name is required.');
    if (metadata.collections.length >= 100) throw new Error('The Memory collection limit has been reached.');
    if (metadata.collections.some(item => item.scope === filter.scope && (item.scope !== 'server' || item.guildId === filter.guildId) && (item.scope !== 'user' || item.userId === filter.userId) && item.name.toLowerCase() === name.toLowerCase())) throw new Error('A collection with that name already exists in this scope.');
    const collection = { id: randomUUID(), name, description: String(input.description || '').trim().slice(0, 300), ...filter, recordIds: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    metadata.collections.unshift(collection);
    persistMetadata(actorId);
    return { ...collection };
  }
  function updateCollection(id, action, recordId, actorId) {
    requireOwner(actorId);
    const collection = metadata.collections.find(item => item.id === String(id));
    if (!collection) throw new Error('Memory collection not found.');
    if (!['add', 'remove'].includes(action)) throw new Error('Collection action must be add or remove.');
    const record = get(recordId, actorId);
    if (!record || record.scope !== collection.scope || (record.scope === 'server' && record.guildId !== collection.guildId) || (record.scope === 'user' && record.userId !== collection.userId)) throw new Error('Collection records must be visible in the same privacy scope.');
    if (action === 'add' && !collection.recordIds.includes(record.id)) {
      if (collection.recordIds.length >= 100) throw new Error('A collection can contain at most 100 records.');
      collection.recordIds.push(record.id);
    }
    if (action === 'remove') collection.recordIds = collection.recordIds.filter(value => value !== record.id);
    collection.updatedAt = new Date().toISOString();
    persistMetadata(actorId);
    return { ...collection, recordIds: [...collection.recordIds] };
  }
  return Object.freeze({ list, get, create, update, copy, compare, archive, restore, link, history, findDuplicates, merge, propose, review, getQueue, getMetadata, updateMetadata, addAnnotation, findByAlias, listBookmarks, listCategories, listCollections, createCollection, updateCollection });
}

module.exports = { createMemoryWorkspace };
