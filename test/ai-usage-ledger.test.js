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

test('default and configured daily allowance supports up to 1,000 requests', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-ai-default-quota-'));
  try {
    const defaultLedger = createAiUsageLedger({ filePath: path.join(root, 'default.sqlite') });
    assert.equal(defaultLedger.getStatus().dailyLimit, 10000);
    defaultLedger.close();

    const cappedLedger = createAiUsageLedger({ filePath: path.join(root, 'capped.sqlite'), dailyLimit: 50000 });
    assert.equal(cappedLedger.getStatus().dailyLimit, 10000);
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

test('AI usage ledger enforces the 10000-request daily ceiling across rolling minute windows', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-ai-daily-ten-thousand-'));
  const filePath = path.join(root, 'usage.sqlite');
  let current = new Date('2026-12-12T00:00:00.000Z');
  const ledger = createAiUsageLedger({ filePath, dailyLimit: 10000, perMinuteLimit: 500, now: () => current });
  try {
    for (let index = 0; index < 10000; index++) {
      if (index > 0 && index % 500 === 0) current = new Date(current.getTime() + 60001);
      ledger.reserveRequest('meta/muse-ember-1.1:free');
    }
    assert.equal(ledger.getStatus().dailyUsed, 10000);
    assert.throws(() => ledger.reserveRequest('meta/muse-ember-1.1:free'), { code: 'AI_DAILY_LIMIT' });
  } finally { ledger.close(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('free-model request ledger accepts a 500-request minute budget and rejects request 501', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-usage-five-hundred-'));
  const filePath = path.join(root, 'usage.sqlite');
  const ledger = createAiUsageLedger({ filePath, dailyLimit: 10000, perMinuteLimit: 500, now: () => new Date('2026-12-12T12:00:10.000Z') });
  try {
    for (let index = 0; index < 500; index++) ledger.reserveRequest('meta/muse-ember-1.1:free');
    assert.equal(ledger.getStatus().perMinuteLimit, 500);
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

test('paid model spend is reserved and capped across daily, monthly and per-request budgets', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-paid-budget-'));
  const ledger = createAiUsageLedger({
    filePath: path.join(root, 'usage.sqlite'), dailyLimit: 20, perMinuteLimit: 20,
    dailyPaidBudgetUsd: 0.20, monthlyPaidBudgetUsd: 0.08, maxPaidRequestUsd: 0.06,
    now: () => new Date('2026-12-12T12:00:10.000Z')
  });
  try {
    const first = ledger.reserveRequest('anthropic/claude-fable-5.2', 0.05);
    ledger.recordOutcome(first.id, 'success', 0.04);
    assert.equal(ledger.getStatus().dailyPaidSpendUsd, 0.04);
    assert.equal(ledger.getStatus().monthlyPaidSpendUsd, 0.04);
    const second = ledger.reserveRequest('google/gemini-4-neon', 0.04);
    ledger.recordOutcome(second.id, 'success', 0.03);
    assert.equal(ledger.getStatus().monthlyPaidSpendUsd, 0.07);
    assert.throws(() => ledger.reserveRequest('anthropic/claude-fable-5.2', 0.02), { code: 'AI_MONTHLY_BUDGET' });
    assert.throws(() => ledger.reserveRequest('anthropic/claude-fable-5.2', 0.07), { code: 'AI_REQUEST_BUDGET' });
    assert.equal(ledger.getStatus().billingRequired, true);
    assert.equal(ledger.getStatus().paidFallback, false);
  } finally { ledger.close(); fs.rmSync(root, { recursive: true, force: true }); }
});
