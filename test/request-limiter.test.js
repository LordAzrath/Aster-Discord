'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequestLimiter } = require('../src/services/request-limiter');


test('default daily API allowance is 100000 and configured values are capped at 100000', () => {
  const defaults = createRequestLimiter();
  assert.equal(defaults.dailyLimit, 100000);
  defaults.close();
  const capped = createRequestLimiter({ dailyLimit: 500000 });
  assert.equal(capped.dailyLimit, 100000);
  capped.close();
});

test('per-client request limiter accepts 500 requests per rolling minute and rejects request 501', () => {
  let time = Date.UTC(2026, 11, 12, 12, 0, 0);
  const limiter = createRequestLimiter({ now: () => time });
  for (let index = 0; index < 500; index++) assert.equal(limiter.consume('companion').allowed, true);
  const limited = limiter.consume('companion');
  assert.equal(limited.allowed, false);
  assert.equal(limited.reason, 'minute');
  assert.equal(limited.minuteUsed, 500);
  assert.ok(limited.retryAfterSeconds >= 1);
  assert.equal(limiter.consume('windows-companion').allowed, true);
});

test('daily request allowance is 100000 across minute windows and resets at UTC midnight', () => {
  let time = Date.UTC(2026, 11, 12, 0, 0, 0);
  const limiter = createRequestLimiter({ now: () => time });
  for (let index = 0; index < 100000; index++) {
    if (index > 0 && index % 500 === 0) time += 60001;
    const result = limiter.consume('companion');
    assert.equal(result.allowed, true, 'request ' + (index + 1) + ' should be allowed');
  }
  time += 60001; // clear the rolling-minute window while remaining on the same UTC day
  const limited = limiter.consume('companion');
  assert.equal(limited.allowed, false);
  assert.equal(limited.reason, 'daily');
  assert.equal(limited.dailyUsed, 100000);
  time = Date.UTC(2026, 11, 13, 0, 0, 0);
  assert.equal(limiter.consume('companion').allowed, true);
});

test('request limiter shares one budget across reads and writes by client identity', () => {
  let time = 100000;
  const limiter = createRequestLimiter({ perMinuteLimit: 2, dailyLimit: 3, now: () => time });
  assert.equal(limiter.consume('companion').allowed, true);
  assert.equal(limiter.consume('companion').allowed, true);
  assert.equal(limiter.consume('companion').reason, 'minute');
  time += 60001;
  assert.equal(limiter.consume('companion').allowed, true);
  assert.equal(limiter.consume('companion').reason, 'daily');
});

test('persistent request budgets survive API process restarts', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-request-limiter-'));
  const filePath = path.join(root, 'api-requests.sqlite');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let time = Date.UTC(2026, 11, 12, 12, 0, 0);
  const first = createRequestLimiter({ filePath, perMinuteLimit: 2, dailyLimit: 3, now: () => time });
  assert.equal(first.persistent, true);
  assert.equal(first.consume('companion').allowed, true);
  assert.equal(first.consume('companion').allowed, true);
  first.close();

  const restarted = createRequestLimiter({ filePath, perMinuteLimit: 2, dailyLimit: 3, now: () => time });
  assert.equal(restarted.consume('companion').reason, 'minute');
  time += 60001;
  assert.equal(restarted.consume('companion').allowed, true);
  assert.equal(restarted.consume('companion').reason, 'daily');
  restarted.close();
});
