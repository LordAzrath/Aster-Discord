'use strict';

function createRequestLimiter({ perMinuteLimit = 500, dailyLimit = 10000, now = () => Date.now() } = {}) {
  const perMinute = Math.max(1, Math.min(500, Number(perMinuteLimit) || 500));
  const daily = Math.max(1, Math.min(10000, Number(dailyLimit) || 10000));
  const clients = new Map();

  function consume(clientId) {
    const key = String(clientId || 'unknown');
    const at = Number(now());
    if (!Number.isFinite(at)) throw new Error('Request limiter clock returned an invalid timestamp.');
    const date = new Date(at);
    const dayStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    const minuteStart = at - 60000;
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

  return Object.freeze({ consume, perMinuteLimit: perMinute, dailyLimit: daily });
}

module.exports = { createRequestLimiter };
