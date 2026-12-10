'use strict';

const CONFIDENCE = new Set(['confirmed', 'observed', 'reported', 'tentative']);

function createMemoryMaintenance({ memoryStore, memoryWorkspace, ownerUserIds = [], now = () => new Date(), staleAfterDays = 180 } = {}) {
  if (!memoryStore || !memoryWorkspace) throw new TypeError('Memory store and workspace are required.');
  const owners = new Set(ownerUserIds.map(String));
  const staleDays = Math.max(1, Math.min(3650, Number(staleAfterDays) || 180));
  const requireOwner = actorId => {
    if (!actorId || !owners.has(String(actorId))) throw new Error('Memory maintenance requires an authenticated configured Aster owner.');
    return String(actorId);
  };
  const ageDays = (value, current) => {
    const time = Date.parse(value || '');
    return Number.isFinite(time) ? Math.max(0, (current - time) / 86400000) : null;
  };

  function report({ guildId = null } = {}, actorId) {
    const owner = requireOwner(actorId);
    const current = now().getTime();
    const scopes = [{ scope: 'misc' }, { scope: 'user' }];
    if (guildId) scopes.push({ scope: 'server', guildId: String(guildId) });
    const records = [];
    const duplicateCandidates = [];
    for (const scope of scopes) {
      const page = memoryWorkspace.list({ ...scope, limit: 200 }, owner);
      for (const item of page.records) {
        const full = memoryWorkspace.get(item.id, owner);
        if (full) records.push(full);
      }
      duplicateCandidates.push(...memoryWorkspace.findDuplicates(scope, owner));
    }
    const stale = [], uncertain = [], missingProvenance = [];
    for (const record of records) {
      const age = ageDays(record.updatedAt, current);
      if (age !== null && age >= staleDays) stale.push({ id: record.id, title: record.title, scope: record.scope, ageDays: Math.floor(age), updatedAt: record.updatedAt });
      if (record.confidence === 'tentative' || record.confidence === 'reported') uncertain.push({ id: record.id, title: record.title, confidence: record.confidence, source: record.source });
      if (!String(record.source || '').trim()) missingProvenance.push({ id: record.id, title: record.title });
    }
    const integrity = memoryStore.verifyIntegrity();
    return {
      generatedAt: now().toISOString(),
      readOnly: true,
      policy: 'Advisory only. No records are changed, merged, promoted or archived by a maintenance report.',
      summary: {
        recordsReviewed: records.length,
        stale: stale.length,
        uncertainConfidence: uncertain.length,
        missingProvenance: missingProvenance.length,
        duplicateCandidates: duplicateCandidates.length,
        integrityOk: Boolean(integrity.ok)
      },
      stale,
      uncertain,
      missingProvenance,
      duplicateCandidates,
      integrity
    };
  }

  function timeline(recordId, actorId, limit = 50) {
    const owner = requireOwner(actorId);
    const record = memoryWorkspace.get(recordId, owner);
    if (!record) throw new Error('Memory record not found in your authorised scope.');
    const revisions = memoryWorkspace.history(recordId, owner, limit);
    const entries = revisions.map(revision => ({
      kind: 'revision',
      revision: revision.revision,
      at: revision.revisionCapturedAt || revision.updatedAt,
      title: revision.title,
      confidence: CONFIDENCE.has(revision.confidence) ? revision.confidence : 'reported',
      source: revision.source
    }));
    entries.push({
      kind: 'current',
      revision: record.revision,
      at: record.updatedAt,
      title: record.title,
      confidence: CONFIDENCE.has(record.confidence) ? record.confidence : 'reported',
      source: record.source
    });
    entries.sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
    return { recordId: record.id, scope: record.scope, entries: entries.slice(-Math.max(1, Math.min(100, Number(limit) || 50))) };
  }

  return Object.freeze({ report, timeline });
}

module.exports = { createMemoryMaintenance };
