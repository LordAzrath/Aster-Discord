'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function createAiUsageLedger({
  filePath,
  dailyLimit = 1000,
  perMinuteLimit = 60,
  now = () => new Date()
} = {}) {
  if (!filePath) throw new TypeError('A persistent AI usage ledger path is required.');
  const daily = Math.max(1, Math.min(1000, Number(dailyLimit) || 1000));
  const perMinute = Math.max(1, Math.min(60, Number(perMinuteLimit) || 60));
  const target = path.resolve(filePath);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  const parent = fs.lstatSync(path.dirname(target));
  if (parent.isSymbolicLink() || !parent.isDirectory()) throw new Error('AI usage ledger directory must be a real directory.');
  if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) throw new Error('AI usage ledger cannot be a symbolic link.');
  const db = new DatabaseSync(target);
  if (process.platform !== 'win32') fs.chmodSync(target, 0o600);
  db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;');
  db.exec('CREATE TABLE IF NOT EXISTS ai_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, occurred_at_ms INTEGER NOT NULL, model_id TEXT NOT NULL, outcome TEXT NOT NULL DEFAULT "reserved")');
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
    const minuteStart = at - 60000;
    const day = Number(db.prepare('SELECT COUNT(*) AS count FROM ai_requests WHERE occurred_at_ms >= ?').get(dayStart).count);
    const minute = Number(db.prepare('SELECT COUNT(*) AS count FROM ai_requests WHERE occurred_at_ms > ?').get(minuteStart).count);
    return { day, minute, dayStart, minuteStart };
  }
  function reserveRequest(modelId) {
    ensureOpen();
    const id = String(modelId || '');
    if (!id.endsWith(':free')) throw Object.assign(new Error('Only explicitly free model IDs may consume AI quota.'), { code: 'PAID_MODEL_BLOCKED' });
    const at = timestamp();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM ai_requests WHERE occurred_at_ms < ?').run(at - 48 * 60 * 60 * 1000);
      const current = counts(at);
      if (current.day >= daily) {
        throw Object.assign(new Error('Aster daily free-model request allowance has been reached.'), { code: 'AI_DAILY_LIMIT', resetAt: new Date(current.dayStart + 86400000).toISOString() });
      }
      if (current.minute >= perMinute) {
        const oldest = Number(db.prepare('SELECT MIN(occurred_at_ms) AS oldest FROM ai_requests WHERE occurred_at_ms > ?').get(current.minuteStart).oldest);
        throw Object.assign(new Error('Aster is sending requests too quickly; wait until the oldest request leaves the rolling 60-second window.'), { code: 'AI_RATE_LIMIT', resetAt: new Date(oldest + 60000).toISOString() });
      }
      const result = db.prepare('INSERT INTO ai_requests(occurred_at_ms,model_id,outcome) VALUES(?,?,?)').run(at, id, 'reserved');
      db.exec('COMMIT');
      return { id: Number(result.lastInsertRowid), dailyUsed: current.day + 1, minuteUsed: current.minute + 1 };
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
    return Object.freeze({
      dailyLimit: daily,
      dailyUsed: current.day,
      dailyRemaining: Math.max(0, daily - current.day),
      dailyResetAt: new Date(current.dayStart + 86400000).toISOString(),
      perMinuteLimit: perMinute,
      minuteUsed: current.minute,
      minuteRemaining: Math.max(0, perMinute - current.minute),
      minuteResetAt: new Date((current.minute ? Number(db.prepare('SELECT MIN(occurred_at_ms) AS oldest FROM ai_requests WHERE occurred_at_ms > ?').get(current.minuteStart).oldest) : at) + 60000).toISOString(),
      minuteWindowMs: 60000,
      billingRequired: false,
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
