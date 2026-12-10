'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEventEngine } = require('../src/services/event-engine');

test('event engine queues an alert for Companion polling without a native listener', () => {
  let time = 1000;
  const engine = createEventEngine({ now: () => time });
  const event = engine.publish({ id: 'mention-1', source: 'discord', category: 'mention', severity: 'info', title: 'Aster mentioned', body: 'Someone mentioned Aster.' });
  assert.equal(event.status, 'queued');
  assert.equal(event.unread, true);
  assert.equal(engine.getEvents()[0].id, 'mention-1');
  assert.deepEqual(engine.getPendingNotifications(), [{
    id: 'mention-1', title: 'Aster mentioned', body: 'Someone mentioned Aster.',
    timestamp: 1000, category: 'mention', severity: 'info'
  }]);
  assert.deepEqual(engine.getHealth(), { detected: 1, accepted: 1, filtered: 0, deduplicated: 0, queued: 1, delivered: 0, failed: 0, rateLimited: 0, buffered: 1, unread: 1, notificationQueue: 1 });
});

test('event engine deduplicates repeated events and records non-notifying diagnostics', () => {
  let time = 1000;
  const engine = createEventEngine({ now: () => time });
  const first = engine.publish({ id: 'same', dedupeKey: 'same', body: 'first' });
  time += 1000;
  const duplicate = engine.publish({ id: 'same', dedupeKey: 'same', body: 'duplicate' });
  const diagnostic = engine.publish({ source: 'gateway', category: 'connection', body: 'Connected', notify: false });
  assert.equal(first.id, duplicate.id);
  assert.equal(diagnostic.status, 'recorded');
  assert.equal(engine.getPendingNotifications().length, 1);
  assert.equal(engine.getHealth().deduplicated, 1);
});

test('event engine rate-limits notification bursts while retaining events', () => {
  let time = 1000;
  const engine = createEventEngine({ now: () => time, notificationLimit: 2 });
  engine.publish({ id: '1', body: 'one' });
  time++;
  engine.publish({ id: '2', body: 'two' });
  time++;
  const third = engine.publish({ id: '3', body: 'three' });
  assert.equal(third.status, 'rate-limited');
  assert.equal(engine.getEvents().length, 3);
  assert.equal(engine.getPendingNotifications().length, 2);
  assert.equal(engine.getHealth().rateLimited, 1);
});

test('event engine marks events read, clears its queue and bounds stored content', () => {
  const engine = createEventEngine({ maxEvents: 2 });
  engine.publish({ id: '1', body: 'a'.repeat(1500) });
  engine.publish({ id: '2', body: 'two', notify: false });
  engine.publish({ id: '3', body: 'x'.repeat(1500) });
  assert.equal(engine.getEvents().length, 2);
  assert.equal(engine.getEvents()[0].id, '3');
  assert.equal(engine.getEvents()[0].body.length, 1200);
  assert.equal(engine.markRead(), 2);
  assert.equal(engine.getHealth().unread, 0);
  assert.equal(engine.clear(), 2);
  assert.equal(engine.getHealth().buffered, 0);
  assert.equal(engine.getHealth().notificationQueue, 0);
});

test('event engine preferences suppress selected categories without hiding their activity', () => {
  const engine = createEventEngine({ initialPreferences: { mention: false } });
  const mention = engine.publish({ id: 'mention-disabled', category: 'mention', title: 'Mention', body: 'Aster mentioned.' });
  assert.equal(mention.alert, false);
  assert.equal(mention.status, 'recorded');
  assert.equal(engine.getEvents()[0].id, 'mention-disabled');
  assert.equal(engine.getPendingNotifications().length, 0);
  engine.setPreferences({ mention: true });
  const next = engine.publish({ id: 'mention-enabled', category: 'mention', title: 'Mention', body: 'Aster mentioned.' });
  assert.equal(next.alert, true);
  assert.equal(engine.getPendingNotifications().length, 1);
});

test('event engine redacts credentials before storing or queueing notifications', () => {
  const engine = createEventEngine();
  const token = 'abcdefghijklmnopqrst.abcdefghi.abcdefghijklmnopqrstuv';
  const event = engine.publish({ id: 'redaction', title: 'Error', body: 'Bearer secret-value DISCORD_TOKEN=another-secret ' + token });
  assert.equal(event.body.includes('secret-value'), false);
  assert.equal(event.body.includes('another-secret'), false);
  assert.equal(event.body.includes(token), false);
  assert.equal(engine.getPendingNotifications()[0].body.includes(token), false);
});

test('event engine acknowledges only queued IDs and counts delivery once', () => {
  const engine = createEventEngine();
  engine.publish({ id: 'one', body: 'one' });
  engine.publish({ id: 'two', body: 'two' });
  assert.equal(engine.markNotificationsDelivered(['one', 'unknown']), 1);
  assert.equal(engine.markNotificationsDelivered(['one']), 0);
  assert.deepEqual(engine.getPendingNotifications().map(item => item.id), ['two']);
  assert.equal(engine.getHealth().delivered, 1);
});


test('clearing activity also resets deduplication and notification rate-limit state', () => {
  let time = 1000;
  const engine = createEventEngine({ now: () => time, notificationLimit: 1 });
  const first = engine.publish({ id: 'repeat-after-clear', dedupeKey: 'repeat-after-clear', body: 'first' });
  assert.equal(first.status, 'queued');
  time++;
  assert.equal(engine.publish({ id: 'rate-limited', body: 'second' }).status, 'rate-limited');
  assert.equal(engine.clear(), 2);
  time++;
  const afterClear = engine.publish({ id: 'repeat-after-clear', dedupeKey: 'repeat-after-clear', body: 'after clear' });
  assert.ok(afterClear);
  assert.equal(afterClear.body, 'after clear');
  assert.equal(afterClear.status, 'queued');
  assert.equal(engine.getPendingNotifications().length, 1);
  assert.equal(engine.getHealth().deduplicated, 0);
  assert.equal(engine.getHealth().rateLimited, 1);
});


test('quiet hours suppress ordinary notifications but preserve critical alerts', () => {
  const engine = createEventEngine();
  engine.setQuietHoursChecker(() => true);
  const ordinary = engine.publish({ id: 'quiet-1', body: 'Ordinary activity.' });
  const critical = engine.publish({ id: 'critical-1', severity: 'critical', body: 'Critical failure.' });
  assert.equal(ordinary.status, 'recorded');
  assert.equal(ordinary.quietHoursSuppressed, true);
  assert.equal(critical.status, 'queued');
  assert.equal(critical.quietHoursSuppressed, false);
  assert.equal(engine.getPendingNotifications().length, 1);
});

test('quiet-hours checker failure does not break event publication', () => {
  const engine = createEventEngine();
  engine.setQuietHoursChecker(() => { throw new Error('timezone unavailable'); });
  assert.equal(engine.publish({ id: 'fallback', body: 'Still recorded.' }).status, 'queued');
});
