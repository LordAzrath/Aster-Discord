'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

// Quotas (fix-list item 5): the shared daily allowance is subdivided so one
// member, one server, or passive activity cannot consume it all, and a
// reserve is held back for the owner. A sub-quota of 0 disables that
// subdivision. Defaults assume the 50/day free allowance: 10 per non-owner
// user, 20 per guild, 10 passive, last 10 reserved for the owner.
function quotaValue(value, fallback, max) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) return fallback;
  return Math.min(max, number);
}

function createAiUsageLedger({
  filePath,
  dailyLimit = 50,
  perMinuteLimit = 20,
  perUserDailyLimit,
  perGuildDailyLimit,
  passiveDailyLimit,
  ownerReserveDaily,
  now = () => new Date()
} = {}) {
  if (!filePath) throw new TypeError('A persistent AI usage ledger path is required.');
  const daily = Math.max(1, Math.min(50, Number(dailyLimit) || 50));
  const perMinute = Math.max(1, Math.min(20, Number(perMinuteLimit) || 20));
  const perUserDaily = quotaValue(perUserDailyLimit, 10, 50);
  const perGuildDaily = quotaValue(perGuildDailyLimit, 20, 50);
  // Default passive/reserve subdivisions scale with a smaller configured
  // daily allowance so they cannot swallow it whole; explicit values are
  // honoured (capped so at least one request remains usable).
  const scaledDefault = Math.min(10, Math.floor(daily / 5));
  const passiveDaily = quotaValue(passiveDailyLimit, scaledDefault, 50);
  const ownerReserve = Math.min(quotaValue(ownerReserveDaily, scaledDefault, 49), Math.max(0, daily - 1));
  const target = path.resolve(filePath);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  const parent = fs.lstatSync(path.dirname(target));
  if (parent.isSymbolicLink() || !parent.isDirectory()) throw new Error('AI usage ledger directory must be a real directory.');
  if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) throw new Error('AI usage ledger cannot be a symbolic link.');
  const db = new DatabaseSync(target);
  if (process.platform !== 'win32') fs.chmodSync(target, 0o600);
  db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;');
  db.exec('CREATE TABLE IF NOT EXISTS ai_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, occurred_at_ms INTEGER NOT NULL, model_id TEXT NOT NULL, outcome TEXT NOT NULL DEFAULT "reserved", cost_micros INTEGER NOT NULL DEFAULT 0)');
  const columns = new Set(db.prepare('PRAGMA table_info(ai_requests)').all().map(row => row.name));
  if (!columns.has('cost_micros')) db.exec('ALTER TABLE ai_requests ADD COLUMN cost_micros INTEGER NOT NULL DEFAULT 0');
  for (const column of ['actor_id', 'guild_id', 'kind']) {
    if (!columns.has(column)) db.exec('ALTER TABLE ai_requests ADD COLUMN ' + column + ' TEXT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS ai_requests_time_idx ON ai_requests(occurred_at_ms)');
  let closed = false;

  function timestamp() {
    const value = now();
    const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
    if (!Number.isFinite(ms)) throw new Error('AI usage clock returned an invalid time.');
    return ms;
  }
  function ensureOpen() {
    if (closed) throw new Error('AI usage ledger is closed.');
  }
  function counts(at) {
    const date = new Date(at);
    const dayStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    const monthStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
    const minuteStart = at - 60000;
    const day = Number(db.prepare('SELECT COUNT(*) AS count FROM ai_requests WHERE occurred_at_ms >= ?').get(dayStart).count);
    const minute = Number(db.prepare('SELECT COUNT(*) AS count FROM ai_requests WHERE occurred_at_ms > ?').get(minuteStart).count);
    return { day, minute, dayStart, monthStart, minuteStart };
  }
  function reserveRequest(modelId, estimatedCostUsd = 0, context = {}) {
    ensureOpen();
    const id = String(modelId || '');
    const estimate = Math.max(0, Number(estimatedCostUsd) || 0);
    if (!id || !id.endsWith(':free')) throw Object.assign(new Error('Only Architect 1 free-model IDs are approved.'), { code: 'PAID_MODEL_BLOCKED' });
    if (estimate > 0) throw Object.assign(new Error('Free model requests cannot reserve paid spend.'), { code: 'INVALID_COST_ESTIMATE' });
    const at = timestamp();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM ai_requests WHERE occurred_at_ms < ?').run(at - 40 * 24 * 60 * 60 * 1000);
      const current = counts(at);
      const actorId = /^\d{17,20}$/.test(String(context.actorId || '')) ? String(context.actorId) : null;
      const guildId = /^\d{17,20}$/.test(String(context.guildId || '')) ? String(context.guildId) : null;
      const kind = ['passive', 'owner', 'member', 'system'].includes(context.kind) ? context.kind : (context.isOwner ? 'owner' : actorId ? 'member' : 'system');
      const isOwner = kind === 'owner' || context.isOwner === true;
      const quotaError = (message, code) => Object.assign(new Error(message), {
        code, resetAt: new Date(current.dayStart + 86400000).toISOString()
      });
      if (kind === 'passive' && passiveDaily > 0) {
        const used = Number(db.prepare("SELECT COUNT(*) AS count FROM ai_requests WHERE occurred_at_ms >= ? AND kind = 'passive'").get(current.dayStart).count);
        if (used >= passiveDaily) throw quotaError('Aster passive-activity daily model quota has been reached; addressed owner chat is unaffected.', 'AI_PASSIVE_LIMIT');
      }
      if (!isOwner && actorId && perUserDaily > 0) {
        const used = Number(db.prepare('SELECT COUNT(*) AS count FROM ai_requests WHERE occurred_at_ms >= ? AND actor_id = ?').get(current.dayStart, actorId).count);
        if (used >= perUserDaily) throw quotaError('Your daily Aster model quota has been reached. The owner reserve is unaffected.', 'AI_USER_LIMIT');
      }
      if (guildId && perGuildDaily > 0) {
        const used = Number(db.prepare('SELECT COUNT(*) AS count FROM ai_requests WHERE occurred_at_ms >= ? AND guild_id = ?').get(current.dayStart, guildId).count);
        if (used >= perGuildDaily) throw quotaError('This server’s daily Aster model quota has been reached.', 'AI_GUILD_LIMIT');
      }
      if (!isOwner && (kind === 'member' || kind === 'passive') && ownerReserve > 0 && current.day >= daily - ownerReserve) {
        throw quotaError('Only the owner-reserved portion of today’s Aster model allowance remains.', 'AI_OWNER_RESERVE');
      }
      if (current.day >= daily) {
        throw Object.assign(new Error('Aster daily free-model request allowance has been reached.'), { code: 'AI_DAILY_LIMIT', resetAt: new Date(current.dayStart + 86400000).toISOString() });
      }
      if (current.minute >= perMinute) {
        const oldest = Number(db.prepare('SELECT MIN(occurred_at_ms) AS oldest FROM ai_requests WHERE occurred_at_ms > ?').get(current.minuteStart).oldest);
        throw Object.assign(new Error('Aster is sending free-model requests too quickly; wait until the oldest request leaves the rolling 60-second window.'), { code: 'AI_RATE_LIMIT', resetAt: new Date(oldest + 60000).toISOString() });
      }
      const result = db.prepare('INSERT INTO ai_requests(occurred_at_ms,model_id,outcome,cost_micros,actor_id,guild_id,kind) VALUES(?,?,?,0,?,?,?)')
        .run(at, id, 'reserved', actorId, guildId, kind);
      db.exec('COMMIT');
      return { id: Number(result.lastInsertRowid), dailyUsed: current.day + 1, minuteUsed: current.minute + 1, estimatedCostUsd: 0 };
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }
  function recordOutcome(id, outcome) {
    ensureOpen();
    const safeOutcome = ['success', 'failed'].includes(outcome) ? outcome : 'failed';
    db.prepare('UPDATE ai_requests SET outcome=? WHERE id=?').run(safeOutcome, Number(id));
  }
  function getStatus() {
    ensureOpen();
    const at = timestamp();
    const current = counts(at);
    const oldest = current.minute ? Number(db.prepare('SELECT MIN(occurred_at_ms) AS oldest FROM ai_requests WHERE occurred_at_ms > ?').get(current.minuteStart).oldest) : at;
    const byKind = {};
    for (const row of db.prepare('SELECT COALESCE(kind, \'system\') AS kind, COUNT(*) AS count FROM ai_requests WHERE occurred_at_ms >= ? GROUP BY kind').all(current.dayStart)) {
      byKind[row.kind] = Number(row.count);
    }
    return Object.freeze({
      quotas: {
        perUserDailyLimit: perUserDaily, perGuildDailyLimit: perGuildDaily,
        passiveDailyLimit: passiveDaily, ownerReserveDaily: ownerReserve,
        usedTodayByKind: byKind,
        passiveUsedToday: byKind.passive || 0,
        ownerReserveRemaining: Math.max(0, daily - Math.max(current.day, daily - ownerReserve))
      },
      dailyLimit: daily,
      dailyUsed: current.day,
      dailyRemaining: Math.max(0, daily - current.day),
      dailyResetAt: new Date(current.dayStart + 86400000).toISOString(),
      perMinuteLimit: perMinute,
      minuteUsed: current.minute,
      minuteRemaining: Math.max(0, perMinute - current.minute),
      minuteResetAt: new Date(oldest + 60000).toISOString(),
      minuteWindowMs: 60000,
      billingRequired: false,
      paidFallback: false,
      costCeilingPence: 0
    });
  }
  function close() {
    if (closed) return;
    closed = true;
    db.close();
  }

  return Object.freeze({ reserveRequest, recordOutcome, getStatus, close, filePath: target });
}

module.exports = { createAiUsageLedger };
