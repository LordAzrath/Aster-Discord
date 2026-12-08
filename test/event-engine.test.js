'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEventEngine } = require('../src/services/event-engine');

test('event engine records activity and routes an alert through one notification adapter', () => {
  const sent = [];
  let time = 1000;
  const engine = createEventEngine({ now: () => time, notify: (...args) => { sent.push(args); return true; } });
  const event = engine.publish({ id: 'mention-1', source: 'discord', category: 'mention', severity: 'info', title: 'Aster mentioned', body: 'Someone mentioned Aster.' });
  assert.equal(event.status, 'queued');
  assert.equal(event.unread, true);
  assert.equal(engine.getEvents()[0].id, 'mention-1');
  assert.equal(sent.length, 1);
  assert.deepEqual(engine.getHealth(), { detected: 1, accepted: 1, filtered: 0, deduplicated: 0, queued: 1, delivered: 0, failed: 0, rateLimited: 0, buffered: 1, unread: 1, notificationQueue: 1 });
});

test('event engine deduplicates repeated events and records non-notifying diagnostics', () => {
  let time = 1000;
  const sent = [];
  const engine = createEventEngine({ now: () => time, notify: (...args) => sent.push(args) });
  const first = engine.publish({ id: 'same', dedupeKey: 'same', body: 'first' });
  time += 1000;
  const duplicate = engine.publish({ id: 'same', dedupeKey: 'same', body: 'duplicate' });
  const diagnostic = engine.publish({ source: 'gateway', category: 'connection', body: 'Connected', notify: false });
  assert.equal(first.id, duplicate.id);
  assert.equal(diagnostic.status, 'recorded');
  assert.equal(sent.length, 1);
  assert.equal(engine.getHealth().deduplicated, 1);
});

test('event engine rate-limits notification bursts while retaining events', () => {
  let time = 1000;
  const sent = [];
  const engine = createEventEngine({ now: () => time, notificationLimit: 2, notify: (...args) => sent.push(args) });
  engine.publish({ id: '1', body: 'one' });
  time++;
  engine.publish({ id: '2', body: 'two' });
  time++;
  const third = engine.publish({ id: '3', body: 'three' });
  assert.equal(sent.length, 2);
  assert.equal(third.status, 'rate-limited');
  assert.equal(engine.getEvents().length, 3);
  assert.equal(engine.getHealth().rateLimited, 1);
});

test('event engine marks events read, clears its in-memory history and bounds stored content', () => {
  const engine = createEventEngine({ notify: () => false, maxEvents: 2 });
  engine.publish({ id: '1', body: 'a'.repeat(1500), notify: false });
  engine.publish({ id: '2', body: 'two', notify: false });
  engine.publish({ id: '3', body: 'x'.repeat(1500), notify: false });
  assert.equal(engine.getEvents().length, 2);
  assert.equal(engine.getEvents()[0].id, '3');
  assert.equal(engine.getEvents()[0].body.length, 1200);
  assert.equal(engine.markRead(), 2);
  assert.equal(engine.getHealth().unread, 0);
  assert.equal(engine.clear(), 2);
  assert.equal(engine.getHealth().buffered, 0);
});

test('event engine preferences suppress selected categories without hiding their activity', () => {
  const sent = [];
  const engine = createEventEngine({ initialPreferences: { mention: false }, notify: (...args) => sent.push(args) });
  const mention = engine.publish({ id: 'mention-disabled', category: 'mention', title: 'Mention', body: 'Aster mentioned.' });
  assert.equal(mention.alert, false);
  assert.equal(mention.status, 'recorded');
  assert.equal(engine.getEvents()[0].id, 'mention-disabled');
  assert.equal(sent.length, 0);
  engine.setPreferences({ mention: true });
  const next = engine.publish({ id: 'mention-enabled', category: 'mention', title: 'Mention', body: 'Aster mentioned.' });
  assert.equal(next.alert, true);
  assert.equal(sent.length, 1);
});

test('event engine redacts credential-like strings before storing or notifying them', () => {
  const sent = [];
  const engine = createEventEngine({ notify: (...args) => sent.push(args) });
  const token = 'abcdefghijklmnopqrst.abcdefghi.abcdefghijklmnopqrstuv';
  const event = engine.publish({ id: 'redaction', title: 'Error', body: 'Bearer secret-value DISCORD_TOKEN=another-secret ' + token });
  assert.equal(event.body.includes('secret-value'), false);
  assert.equal(event.body.includes('another-secret'), false);
  assert.equal(event.body.includes(token), false);
  assert.equal(sent[0][1].includes(token), false);
});
