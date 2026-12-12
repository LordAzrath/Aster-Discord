'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function createRequestLimiter({ perMinuteLimit = 500, dailyLimit = 100000, now = () => Date.now(), filePath = null } = {}) {
  const perMinute = Math.max(1, Math.min(500, Number(perMinuteLimit) || 500));
  const daily = Math.max(1, Math.min(100000, Number(dailyLimit) || 100000));
  const clients = new Map();
  let db = null;
  let lastPruneAt = 0;
  if (filePath) {
    fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
    db = new DatabaseSync(path.resolve(filePath));
    db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS api_requests (client_id TEXT NOT NULL, occurred_at_ms INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS idx_api_requests_client_time ON api_requests(client_id, occurred_at_ms);');
  }
  const dailyCount = db?.prepare('SELECT COUNT(*) AS count FROM api_requests WHERE client_id = ? AND occurred_at_ms >= ?');
  const minuteCount = db?.prepare('SELECT COUNT(*) AS count, MIN(occurred_at_ms) AS oldest FROM api_requests WHERE client_id = ? AND occurred_at_ms > ?');

  function consume(clientId) {
    const key = String(clientId || 'unknown');
    const at = Number(now());
    if (!Number.isFinite(at)) throw new Error('Request limiter clock returned an invalid timestamp.');
    const date = new Date(at);
    const dayStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    const minuteStart = at - 60000;
    if (db) {
      const recentCount = Number(dailyCount.get(key, dayStart).count) || 0;
      const minute = minuteCount.get(key, minuteStart);
      const minuteUsed = Number(minute.count) || 0;
      if (minuteUsed >= perMinute) {
        const oldest = Number(minute.oldest);
        const retryAfterSeconds = Math.max(1, Math.ceil((oldest + 60000 - at) / 1000));
        return { allowed: false, reason: 'minute', retryAfterSeconds, minuteUsed, dailyUsed: recentCount, perMinuteLimit: perMinute, dailyLimit: daily };
      }
      if (recentCount >= daily) {
        const retryAfterSeconds = Math.max(1, Math.ceil((dayStart + 86400000 - at) / 1000));
        return { allowed: false, reason: 'daily', retryAfterSeconds, minuteUsed, dailyUsed: recentCount, perMinuteLimit: perMinute, dailyLimit: daily };
      }
      db.prepare('INSERT INTO api_requests(client_id, occurred_at_ms) VALUES (?, ?)').run(key, at);
      if (at - lastPruneAt > 60000) {
        db.prepare('DELETE FROM api_requests WHERE occurred_at_ms < ?').run(dayStart);
        lastPruneAt = at;
      }
      return { allowed: true, minuteUsed: minuteUsed + 1, dailyUsed: recentCount + 1, perMinuteLimit: perMinute, dailyLimit: daily };
    }
    const recent = (clients.get(key) || []).filter(timestamp => timestamp >= dayStart);
    const minute = recent.filter(timestamp => timestamp > minuteStart);
    if (minute.length >= perMinute) {
      const retryAfterSeconds = Math.max(1, Math.ceil((minute[0] + 60000 - at) / 1000));
      clients.set(key, recent);
      return { allowed: false, reason: 'minute', retryAfterSeconds, minuteUsed: minute.length, dailyUsed: recent.length, perMinuteLimit: perMinute, dailyLimit: daily };
    }
    if (recent.length >= daily) {
      const retryAfterSeconds = Math.max(1, Math.ceil((dayStart + 86400000 - at) / 1000));
      clients.set(key, recent);
      return { allowed: false, reason: 'daily', retryAfterSeconds, minuteUsed: minute.length, dailyUsed: recent.length, perMinuteLimit: perMinute, dailyLimit: daily };
    }
    recent.push(at);
    clients.set(key, recent);
    if (clients.size > 500) {
      for (const [id, timestamps] of clients) if (!timestamps.length || timestamps[timestamps.length - 1] < dayStart) clients.delete(id);
    }
    return { allowed: true, minuteUsed: minute.length + 1, dailyUsed: recent.length, perMinuteLimit: perMinute, dailyLimit: daily };
  }

  function close() {
    if (!db) return;
    db.close();
    db = null;
  }

  return Object.freeze({ consume, close, perMinuteLimit: perMinute, dailyLimit: daily, persistent: Boolean(filePath) });
}

module.exports = { createRequestLimiter };
