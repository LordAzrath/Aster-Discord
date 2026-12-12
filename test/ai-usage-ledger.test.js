'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAiUsageLedger } = require('../src/services/ai-usage-ledger');

test('AI usage ledger persists counts across restarts and enforces the daily ceiling', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-ai-quota-'));
  const filePath = path.join(root, 'usage.sqlite');
  const now = () => new Date('2026-12-11T12:00:00.000Z');
  try {
    let ledger = createAiUsageLedger({ filePath, dailyLimit: 2, perMinuteLimit: 2, now });
    ledger.reserveRequest('meta/muse-ember-1.1:free');
    ledger.reserveRequest('google/gemma-4-26b-a4b-it:free');
    assert.equal(ledger.getStatus().dailyUsed, 2);
    ledger.close();

    ledger = createAiUsageLedger({ filePath, dailyLimit: 2, perMinuteLimit: 2, now });
    assert.equal(ledger.getStatus().dailyRemaining, 0);
    assert.throws(() => ledger.reserveRequest('nvidia/nemotron-3-ultra-550b-a55b:free'), { code: 'AI_DAILY_LIMIT' });
    ledger.close();
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('default daily allowance is limited to 50 free-model requests', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-ai-default-quota-'));
  try {
    const defaultLedger = createAiUsageLedger({ filePath: path.join(root, 'default.sqlite') });
    assert.equal(defaultLedger.getStatus().dailyLimit, 50);
    defaultLedger.close();

    const cappedLedger = createAiUsageLedger({ filePath: path.join(root, 'capped.sqlite'), dailyLimit: 50000 });
    assert.equal(cappedLedger.getStatus().dailyLimit, 50);
    cappedLedger.close();
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('AI usage ledger enforces the per-minute ceiling and rejects paid model IDs', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-ai-minute-'));
  let current = new Date('2026-12-11T12:00:10.000Z');
  const filePath = path.join(root, 'usage.sqlite');
  const ledger = createAiUsageLedger({ filePath, dailyLimit: 5, perMinuteLimit: 1, now: () => current });
  try {
    ledger.reserveRequest('meta/muse-ember-1.1:free');
    assert.throws(() => ledger.reserveRequest('google/gemma-4-26b-a4b-it:free'), { code: 'AI_RATE_LIMIT' });
    assert.throws(() => ledger.reserveRequest('some/paid-model'), { code: 'PAID_MODEL_BLOCKED' });
    current = new Date('2026-12-11T12:01:10.000Z');
    assert.equal(ledger.reserveRequest('google/gemma-4-26b-a4b-it:free').minuteUsed, 1);
    assert.equal(ledger.getStatus().dailyUsed, 2);
  } finally {
    ledger.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('free-model ledger enforces the 50-request daily ceiling', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-ai-daily-fifty-'));
  const filePath = path.join(root, 'usage.sqlite');
  let current = new Date('2026-12-12T00:00:00.000Z');
  const ledger = createAiUsageLedger({ filePath, dailyLimit: 10000, perMinuteLimit: 500, now: () => current });
  try {
    for (let index = 0; index < 50; index++) {
      if (index > 0 && index % 20 === 0) current = new Date(current.getTime() + 60001);
      ledger.reserveRequest('meta/muse-ember-1.1:free');
    }
    assert.equal(ledger.getStatus().dailyUsed, 50);
    assert.throws(() => ledger.reserveRequest('meta/muse-ember-1.1:free'), { code: 'AI_DAILY_LIMIT' });
  } finally { ledger.close(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('free-model request ledger enforces a 20-request rolling minute ceiling', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-usage-twenty-'));
  const filePath = path.join(root, 'usage.sqlite');
  const ledger = createAiUsageLedger({ filePath, dailyLimit: 50, perMinuteLimit: 500, now: () => new Date('2026-12-12T12:00:10.000Z') });
  try {
    for (let index = 0; index < 20; index++) ledger.reserveRequest('meta/muse-ember-1.1:free');
    assert.equal(ledger.getStatus().perMinuteLimit, 20);
    assert.equal(ledger.getStatus().minuteRemaining, 0);
    assert.throws(() => ledger.reserveRequest('meta/muse-ember-1.1:free'), { code: 'AI_RATE_LIMIT' });
  } finally { ledger.close(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('per-minute request limit is a true rolling 60-second window', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-ai-rolling-minute-'));
  const filePath = path.join(root, 'usage.sqlite');
  let current = new Date('2026-12-12T12:00:59.000Z');
  const ledger = createAiUsageLedger({ filePath, dailyLimit: 100, perMinuteLimit: 1, now: () => current });
  try {
    ledger.reserveRequest('meta/muse-ember-1.1:free');
    current = new Date('2026-12-12T12:01:00.000Z');
    assert.throws(() => ledger.reserveRequest('meta/muse-ember-1.1:free'), { code: 'AI_RATE_LIMIT' });
    current = new Date('2026-12-12T12:01:58.000Z');
    assert.throws(() => ledger.reserveRequest('meta/muse-ember-1.1:free'), { code: 'AI_RATE_LIMIT' });
    current = new Date('2026-12-12T12:01:59.001Z');
    assert.equal(ledger.reserveRequest('meta/muse-ember-1.1:free').minuteUsed, 1);
  } finally { ledger.close(); fs.rmSync(root, { recursive: true, force: true }); }
});

