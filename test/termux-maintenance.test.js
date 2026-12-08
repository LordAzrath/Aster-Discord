'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const shortcuts = fs.readFileSync(path.join(root, 'scripts/install-termux-shortcuts.sh'), 'utf8');
const service = fs.readFileSync(path.join(root, 'scripts/aster-service.sh'), 'utf8');
const health = fs.readFileSync(path.join(root, 'scripts/aster-health.sh'), 'utf8');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');

test('Termux commands expose standalone and Aster-prefixed app update synonyms', () => {
  for (const value of ['Aster()', 'Update()', 'App()', 'Companion()', 'Boot()', 'UpdateApp()', 'aster_dispatch', 'Aster Update App', 'Aster App Update', 'Update App', 'App Update']) {
    assert.ok(shortcuts.includes(value), 'missing command alias: ' + value);
  }
});

test('Termux Widget exposes standalone operational and maintenance shortcuts', () => {
  for (const value of ['"Health Checkup"', '"Maintenance"', '"Reliability"', '"Stability"', '"Security"', '"Feature Freeze"', '"App Update"', '"Update App"', '"Notifications Test"']) {
    assert.ok(shortcuts.includes(value), 'missing Widget shortcut: ' + value);
  }
  assert.match(shortcuts, /name without the "Aster " prefix|entries are intentionally standalone/i);
});

test('service manager serializes operations and detects duplicate Aster processes', () => {
  assert.ok(service.includes('acquire_control_lock'));
  assert.match(service, /multiple Aster processes/i);
  assert.ok(service.includes('mapfile -t pids'));
  assert.ok(service.includes('kill -TERM'));
});

test('health checkup inspects authenticated Companion polling without exposing its token', () => {
  assert.ok(health.includes('127.0.0.1:8787/api/companion/health'));
  assert.ok(health.includes("p.connected?'connected':'waiting'"));
  assert.ok(health.includes('lastPollAt'));
  assert.equal(health.includes('127.0.0.1:8789/health'), false);
  assert.ok(health.includes('token-missing') === false);
  assert.ok(health.includes('Companion → Connect alerts'));
  assert.ok(health.includes('Connect alerts'));
  assert.ok(health.includes('notification-settings.json'));
  assert.equal(health.includes('echo "$token"'), false);
});

test('notification documentation describes Companion polling rather than the retired alert bridge', () => {
  assert.ok(readme.includes('127.0.0.1:8787/api/companion/events'));
  assert.ok(readme.includes('127.0.0.1:8787/api/companion/health'));
  assert.ok(readme.includes('Notification Access is optional'));
  assert.equal(readme.includes('Aster 0.9.6 continues to send alerts'), false);
  assert.equal(readme.includes('same 127.0.0.1:8789 bridge used for real alerts'), false);
});
