'use strict';

const DEFAULT_LIMIT = 250;
const DEFAULT_PENDING_LIMIT = 100;
const DEFAULT_DEDUPE_MS = 15000;
const DEFAULT_PREFERENCES = Object.freeze({ 'direct-message': true, mention: true, reply: true, reaction: true, error: true, warning: true, connection: true, diagnostic: true });

function clean(value, max = 1200) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,}\b/g, '[REDACTED_TOKEN]').replace(/(Bearer\s+)[^\s]+/gi, '$1[REDACTED]').replace(/(DISCORD_TOKEN\s*=\s*)[^\s]+/gi, '$1[REDACTED]').trim().slice(0, max);
}

function createEventEngine({ logger = console, now = () => Date.now(), maxEvents = DEFAULT_LIMIT, maxPending = DEFAULT_PENDING_LIMIT, dedupeMs = DEFAULT_DEDUPE_MS, notificationLimit = 12, initialPreferences = {} } = {}) {
  const events = [];
  const pendingNotifications = [];
  const dedupe = new Map();
  const notificationTimes = [];
  const counters = { detected: 0, accepted: 0, filtered: 0, deduplicated: 0, queued: 0, delivered: 0, failed: 0, rateLimited: 0 };
  const preferences = { ...DEFAULT_PREFERENCES };
  let quietHoursChecker = () => false;
  for (const [key, value] of Object.entries(initialPreferences || {})) if (Object.hasOwn(DEFAULT_PREFERENCES, key) && typeof value === 'boolean') preferences[key] = value;

  function trim() {
    while (events.length > maxEvents) events.pop();
    while (pendingNotifications.length > maxPending) pendingNotifications.shift();
    const cutoff = now() - Math.max(dedupeMs * 4, 60000);
    for (const [key, time] of dedupe) if (time < cutoff) dedupe.delete(key);
    while (notificationTimes.length && now() - notificationTimes[0] > 60000) notificationTimes.shift();
  }

  function track(name, amount = 1) {
    if (Object.hasOwn(counters, name)) counters[name] += amount;
  }

  function publish(input = {}) {
    track('detected');
    const source = clean(input.source || 'aster', 40);
    const category = clean(input.category || 'activity', 40);
    const severity = ['info', 'success', 'warning', 'error', 'critical'].includes(input.severity) ? input.severity : 'info';
    const title = clean(input.title || 'Aster activity', 120);
    const body = clean(input.body || input.summary || title, 1200);
    if (!body) { track('filtered'); return null; }

    const dedupeKey = clean(input.dedupeKey || input.id || '', 180);
    if (dedupeKey && dedupe.has(dedupeKey) && now() - dedupe.get(dedupeKey) < dedupeMs) {
      track('deduplicated');
      return events.find(item => item.dedupeKey === dedupeKey) || null;
    }
    if (dedupeKey) dedupe.set(dedupeKey, now());

    let quietHoursSuppressed = false;
    if (severity !== 'critical') { try { quietHoursSuppressed = Boolean(quietHoursChecker()); } catch { quietHoursSuppressed = false; } }
    const alert = input.notify !== false && preferences[category] !== false && !quietHoursSuppressed;
    const event = {
      id: clean(input.id || (source + ':' + now() + ':' + Math.random().toString(36).slice(2, 8)), 128),
      source, category, severity, title, body,
      content: body, author: clean(input.author || 'Aster', 100),
      guildName: clean(input.guildName || 'Aster', 100),
      channelName: clean(input.channelName || category, 100),
      channelId: clean(input.channelId || '', 24),
      messageId: clean(input.messageId || '', 24),
      time: new Date(now()).toISOString(),
      timestamp: now(),
      alert, quietHoursSuppressed, unread: true, status: alert ? 'queued' : 'recorded',
      dedupeKey
    };
    events.unshift(event);
    track('accepted');
    trim();

    if (alert) {
      while (notificationTimes.length && now() - notificationTimes[0] > 60000) notificationTimes.shift();
      if (notificationTimes.length >= notificationLimit && severity !== 'critical') {
        event.status = 'rate-limited';
        track('rateLimited');
        return event;
      }
      notificationTimes.push(now());
      pendingNotifications.push(event);
      track('queued');
      trim();
    }
    return event;
  }

  function filtered(reason = 'policy') {
    track('detected');
    track('filtered');
    return { reason: clean(reason, 60), at: now() };
  }

  function markRead(ids) {
    const selected = ids ? new Set(ids.map(String)) : null;
    let changed = 0;
    for (const event of events) {
      if (selected ? selected.has(event.id) : true) {
        if (event.unread) changed++;
        event.unread = false;
      }
    }
    return changed;
  }

  function markNotificationsDelivered(ids = []) {
    const selected = new Set(ids.map(String));
    if (!selected.size) return 0;
    let changed = 0;
    for (let i = pendingNotifications.length - 1; i >= 0; i--) {
      const event = pendingNotifications[i];
      if (!selected.has(event.id)) continue;
      event.status = 'delivered';
      pendingNotifications.splice(i, 1);
      changed++;
    }
    track('delivered', changed);
    return changed;
  }

  function clear() {
    const count = events.length;
    events.length = 0;
    pendingNotifications.length = 0;
    dedupe.clear();
    notificationTimes.length = 0;
    return count;
  }

  function getEvents({ limit = 100, unreadOnly = false, category = null } = {}) {
    return events.filter(event => (!unreadOnly || event.unread) && (!category || event.category === category)).slice(0, Math.max(1, Math.min(250, Number(limit) || 100))).map(event => ({ ...event }));
  }

  function getPendingNotifications({ limit = 20 } = {}) {
    return pendingNotifications.slice(0, Math.max(1, Math.min(100, Number(limit) || 20))).map(event => ({
      id: event.id, title: event.title, body: event.body, timestamp: event.timestamp,
      category: event.category, severity: event.severity
    }));
  }

  function getActivity() { return getEvents({ limit: 100 }); }
  function setQuietHoursChecker(checker) { if (typeof checker !== 'function') throw new TypeError('Quiet-hours checker must be a function.'); quietHoursChecker = checker; }
  function getPreferences() { return { ...preferences }; }
  function setPreferences(next = {}) {
    for (const [key, value] of Object.entries(next)) {
      if (Object.hasOwn(DEFAULT_PREFERENCES, key) && typeof value === 'boolean') preferences[key] = value;
    }
    return getPreferences();
  }
  function getHealth() {
    return { ...counters, buffered: events.length, unread: events.filter(event => event.unread).length, notificationQueue: pendingNotifications.length };
  }

  return Object.freeze({ publish, filtered, markRead, markNotificationsDelivered, clear, getEvents, getPendingNotifications, getActivity, getHealth, getPreferences, setPreferences, setQuietHoursChecker });
}

module.exports = { createEventEngine, DEFAULT_PREFERENCES };
