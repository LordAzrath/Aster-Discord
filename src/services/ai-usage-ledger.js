'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function createAiUsageLedger({
  filePath,
  dailyLimit = 10000,
  perMinuteLimit = 500,
  dailyPaidBudgetUsd = 0,
  monthlyPaidBudgetUsd = 0,
  maxPaidRequestUsd = 0,
  now = () => new Date()
} = {}) {
  if (!filePath) throw new TypeError('A persistent AI usage ledger path is required.');
  const daily = Math.max(1, Math.min(10000, Number(dailyLimit) || 10000));
  const perMinute = Math.max(1, Math.min(500, Number(perMinuteLimit) || 500));
  const dailyBudget = Math.max(0, Math.min(100, Number(dailyPaidBudgetUsd) || 0));
  const monthlyBudget = Math.max(0, Math.min(500, Number(monthlyPaidBudgetUsd) || 0));
  const requestBudget = Math.max(0, Math.min(10, Number(maxPaidRequestUsd) || 0));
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
    const dailyCost = Number(db.prepare('SELECT COALESCE(SUM(cost_micros),0) AS total FROM ai_requests WHERE occurred_at_ms >= ?').get(dayStart).total) / 1_000_000;
    const monthlyCost = Number(db.prepare('SELECT COALESCE(SUM(cost_micros),0) AS total FROM ai_requests WHERE occurred_at_ms >= ?').get(monthStart).total) / 1_000_000;
    return { day, minute, dayStart, monthStart, minuteStart, dailyCost, monthlyCost };
  }
  function reserveRequest(modelId, estimatedCostUsd = 0) {
    ensureOpen();
    const id = String(modelId || '');
    const paid = !id.endsWith(':free');
    const estimate = Math.max(0, Number(estimatedCostUsd) || 0);
    if (!id) throw Object.assign(new Error('A model ID is required for usage accounting.'), { code: 'MODEL_NOT_APPROVED' });
    if (paid && (!dailyBudget || !monthlyBudget || !requestBudget)) {
      throw Object.assign(new Error('Paid model calls are disabled because no positive USD spend limits are configured.'), { code: 'PAID_MODEL_BLOCKED' });
    }
    if (!paid && estimate > 0) throw Object.assign(new Error('Free model requests cannot reserve paid spend.'), { code: 'INVALID_COST_ESTIMATE' });
    if (paid && (!Number.isFinite(estimate) || estimate <= 0 || estimate > requestBudget)) {
      throw Object.assign(new Error('The estimated cost of this request exceeds Aster’s per-request paid-model ceiling.'), { code: 'AI_REQUEST_BUDGET', estimatedCostUsd: estimate, maxRequestUsd: requestBudget });
    }
    const at = timestamp();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM ai_requests WHERE occurred_at_ms < ?').run(at - 40 * 24 * 60 * 60 * 1000);
      const current = counts(at);
      if (current.day >= daily) {
        throw Object.assign(new Error('Aster daily model-request allowance has been reached.'), { code: 'AI_DAILY_LIMIT', resetAt: new Date(current.dayStart + 86400000).toISOString() });
      }
      if (current.minute >= perMinute) {
        const oldest = Number(db.prepare('SELECT MIN(occurred_at_ms) AS oldest FROM ai_requests WHERE occurred_at_ms > ?').get(current.minuteStart).oldest);
        throw Object.assign(new Error('Aster is sending requests too quickly; wait until the oldest request leaves the rolling 60-second window.'), { code: 'AI_RATE_LIMIT', resetAt: new Date(oldest + 60000).toISOString() });
      }
      if (paid && current.dailyCost + estimate > dailyBudget + 1e-9) {
        throw Object.assign(new Error('Aster’s daily paid-model budget is exhausted or this request would exceed it.'), { code: 'AI_DAILY_BUDGET', dailyBudgetUsd: dailyBudget, dailySpendUsd: current.dailyCost, estimatedCostUsd: estimate });
      }
      if (paid && current.monthlyCost + estimate > monthlyBudget + 1e-9) {
        throw Object.assign(new Error('Aster’s monthly paid-model budget is exhausted or this request would exceed it.'), { code: 'AI_MONTHLY_BUDGET', monthlyBudgetUsd: monthlyBudget, monthlySpendUsd: current.monthlyCost, estimatedCostUsd: estimate });
      }
      const result = db.prepare('INSERT INTO ai_requests(occurred_at_ms,model_id,outcome,cost_micros) VALUES(?,?,?,?)')
        .run(at, id, 'reserved', Math.ceil(estimate * 1_000_000));
      db.exec('COMMIT');
      return { id: Number(result.lastInsertRowid), dailyUsed: current.day + 1, minuteUsed: current.minute + 1, estimatedCostUsd: estimate };
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  }
  function recordOutcome(id, outcome, actualCostUsd = undefined) {
    ensureOpen();
    const safeOutcome = ['success', 'failed'].includes(outcome) ? outcome : 'failed';
    if (actualCostUsd === undefined || actualCostUsd === null) {
      db.prepare('UPDATE ai_requests SET outcome=? WHERE id=?').run(safeOutcome, Number(id));
    } else {
      const cost = Math.max(0, Number(actualCostUsd) || 0);
      db.prepare('UPDATE ai_requests SET outcome=?,cost_micros=? WHERE id=?').run(safeOutcome, Math.ceil(cost * 1_000_000), Number(id));
    }
  }
  function getStatus() {
    ensureOpen();
    const at = timestamp();
    const current = counts(at);
    const oldest = current.minute ? Number(db.prepare('SELECT MIN(occurred_at_ms) AS oldest FROM ai_requests WHERE occurred_at_ms > ?').get(current.minuteStart).oldest) : at;
    return Object.freeze({
      dailyLimit: daily,
      dailyUsed: current.day,
      dailyRemaining: Math.max(0, daily - current.day),
      dailyResetAt: new Date(current.dayStart + 86400000).toISOString(),
      perMinuteLimit: perMinute,
      minuteUsed: current.minute,
      minuteRemaining: Math.max(0, perMinute - current.minute),
      minuteResetAt: new Date(oldest + 60000).toISOString(),
      minuteWindowMs: 60000,
      billingRequired: dailyBudget > 0 && monthlyBudget > 0,
      paidFallback: false,
      dailyBudgetUsd: dailyBudget || null,
      dailyPaidSpendUsd: Number(current.dailyCost.toFixed(6)),
      dailyBudgetRemainingUsd: dailyBudget > 0 ? Math.max(0, Number((dailyBudget - current.dailyCost).toFixed(6))) : null,
      monthlyBudgetUsd: monthlyBudget || null,
      monthlyPaidSpendUsd: Number(current.monthlyCost.toFixed(6)),
      monthlyBudgetRemainingUsd: monthlyBudget > 0 ? Math.max(0, Number((monthlyBudget - current.monthlyCost).toFixed(6))) : null,
      maxPaidRequestUsd: requestBudget || null,
      costCeilingPence: dailyBudget > 0 ? null : 0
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
