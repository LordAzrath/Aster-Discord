'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMemoryMaintenance } = require('../src/services/memory-maintenance');

function fixture() {
  const owner = '12345678901234567';
  const records = [
    { id: 'old', title: 'Old note', scope: 'misc', confidence: 'tentative', source: 'owner', updatedAt: '2025-01-01T00:00:00.000Z', revision: 2 },
    { id: 'fresh', title: 'Fresh note', scope: 'user', confidence: 'confirmed', source: 'owner', updatedAt: '2026-12-01T00:00:00.000Z', revision: 1 }
  ];
  const memoryStore = {
    verifyIntegrity: () => ({ ok: true, checks: ['ok'] })
  };
  const memoryWorkspace = {
    list: ({ scope }) => ({ records: records.filter(record => record.scope === scope) }),
    get: id => records.find(record => record.id === id) || null,
    findDuplicates: () => [],
    history: () => [{ revision: 1, revisionCapturedAt: '2024-12-01T00:00:00.000Z', title: 'Earlier title', confidence: 'reported', source: 'owner' }]
  };
  return { owner, memoryStore, memoryWorkspace };
}

test('maintenance report is read-only and identifies stale and uncertain records', () => {
  const { owner, memoryStore, memoryWorkspace } = fixture();
  const service = createMemoryMaintenance({ memoryStore, memoryWorkspace, ownerUserIds: [owner], now: () => new Date('2026-12-10T00:00:00.000Z') });
  const result = service.report({}, owner);
  assert.equal(result.readOnly, true);
  assert.equal(result.summary.recordsReviewed, 2);
  assert.equal(result.summary.stale, 1);
  assert.equal(result.summary.uncertainConfidence, 1);
  assert.equal(result.summary.integrityOk, true);
});

test('maintenance report rejects non-owners', () => {
  const { memoryStore, memoryWorkspace } = fixture();
  const service = createMemoryMaintenance({ memoryStore, memoryWorkspace, ownerUserIds: [] });
  assert.throws(() => service.report({}, 'not-owner'), /authenticated configured Aster owner/);
});

test('timeline returns scoped revision metadata in chronological order', () => {
  const { owner, memoryStore, memoryWorkspace } = fixture();
  const service = createMemoryMaintenance({ memoryStore, memoryWorkspace, ownerUserIds: [owner] });
  const result = service.timeline('old', owner);
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[0].kind, 'revision');
  assert.equal(result.entries[1].kind, 'current');
});

test('timeline does not reveal records outside the workspace scope', () => {
  const { owner, memoryStore, memoryWorkspace } = fixture();
  memoryWorkspace.get = () => null;
  const service = createMemoryMaintenance({ memoryStore, memoryWorkspace, ownerUserIds: [owner] });
  assert.throws(() => service.timeline('private', owner), /authorised scope/);
});
