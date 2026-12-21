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
    // In-memory path keeps timestamps sorted with a head offset so pruning
    // and counting are O(log n) instead of filtering the whole day per call
    // (the 100000/day allowance made the old filter quadratic).
    let entry = clients.get(key);
    if (!entry) { entry = { times: [], head: 0 }; clients.set(key, entry); }
    while (entry.head < entry.times.length && entry.times[entry.head] < dayStart) entry.head += 1;
    if (entry.head > 1024 && entry.head * 2 > entry.times.length) {
      entry.times = entry.times.slice(entry.head);
      entry.head = 0;
    }
    const dailyUsed = entry.times.length - entry.head;
    let low = entry.head;
    let high = entry.times.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (entry.times[mid] > minuteStart) high = mid; else low = mid + 1;
    }
    const minuteUsed = entry.times.length - low;
    if (minuteUsed >= perMinute) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.times[low] + 60000 - at) / 1000));
      return { allowed: false, reason: 'minute', retryAfterSeconds, minuteUsed, dailyUsed, perMinuteLimit: perMinute, dailyLimit: daily };
    }
    if (dailyUsed >= daily) {
      const retryAfterSeconds = Math.max(1, Math.ceil((dayStart + 86400000 - at) / 1000));
      return { allowed: false, reason: 'daily', retryAfterSeconds, minuteUsed, dailyUsed, perMinuteLimit: perMinute, dailyLimit: daily };
    }
    if (!entry.times.length || at >= entry.times[entry.times.length - 1]) entry.times.push(at);
    else {
      let insertLow = entry.head;
      let insertHigh = entry.times.length;
      while (insertLow < insertHigh) {
        const mid = (insertLow + insertHigh) >> 1;
        if (entry.times[mid] > at) insertHigh = mid; else insertLow = mid + 1;
      }
      entry.times.splice(insertLow, 0, at);
    }
    if (clients.size > 500) {
      for (const [id, value] of clients) {
        if (value.head >= value.times.length || value.times[value.times.length - 1] < dayStart) clients.delete(id);
      }
    }
    return { allowed: true, minuteUsed: minuteUsed + 1, dailyUsed: dailyUsed + 1, perMinuteLimit: perMinute, dailyLimit: daily };
  }

  function close() {
    if (!db) return;
    db.close();
    db = null;
  }

  return Object.freeze({ consume, close, perMinuteLimit: perMinute, dailyLimit: daily, persistent: Boolean(filePath) });
}

module.exports = { createRequestLimiter };
