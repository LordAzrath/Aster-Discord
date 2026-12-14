'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  parsePassiveDecision,
  PASSIVE_DECISION_MIN_MS,
  PASSIVE_DECISION_MAX_MS,
  PASSIVE_DECISION_DEFAULT_MS
} = require('../src/services/autonomous-activity-decision');

test('passive activity accepts a model-selected message and bounds its next decision time', () => {
  const decision = parsePassiveDecision(JSON.stringify({
    action: 'message',
    message: 'A genuinely useful follow-up.',
    sessionId: null,
    nextCheckMinutes: 8
  }));
  assert.deepEqual(decision, {
    valid: true,
    action: 'message',
    message: 'A genuinely useful follow-up.',
    sessionId: null,
    nextCheckMinutes: 8
  });
  assert.equal(PASSIVE_DECISION_MIN_MS, 180000);
  assert.equal(PASSIVE_DECISION_MAX_MS, 1800000);
  assert.equal(PASSIVE_DECISION_DEFAULT_MS, 900000);
});

test('no-action and wait decisions schedule later reassessment without messaging', () => {
  assert.deepEqual(parsePassiveDecision('[[NO_ACTION]]'), {
    valid: true, action: 'wait', nextCheckMinutes: 15
  });
  assert.deepEqual(parsePassiveDecision('{"action":"wait","nextCheckMinutes":25}'), {
    valid: true, action: 'wait', nextCheckMinutes: 25
  });
});

test('fenced JSON is accepted and next decision intervals are clamped', () => {
  assert.equal(parsePassiveDecision('```json\n{"action":"wait","nextCheckMinutes":1}\n```').nextCheckMinutes, 3);
  assert.equal(parsePassiveDecision('{"action":"wait","nextCheckMinutes":90}').nextCheckMinutes, 30);
});

test('malformed or unstructured model output fails closed', () => {
  for (const value of ['', 'Aster is thinking...', 'not json', '{"action":"message","message":""}', '{"action":"send"}']) {
    const result = parsePassiveDecision(value);
    assert.equal(result.action, 'wait');
    assert.equal(result.valid, false);
    assert.equal(result.nextCheckMinutes, 15);
  }
});

test('autonomous message text is bounded before it is stored', () => {
  const result = parsePassiveDecision(JSON.stringify({
    action: 'message', message: 'x'.repeat(5000), nextCheckMinutes: 10
  }));
  assert.equal(result.message.length, 4000);
});

test('autonomous Companion messages are delivered when committed to the local conversation journal', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  assert.match(source, /messageId: 'passive-' \+ now, deliveryStatus: 'sent', source: 'passive-activity'/);
});

test('autonomous message decisions can select a validated Companion session', () => {
  const decision = parsePassiveDecision(JSON.stringify({
    action: 'message', message: 'Continue this conversation.', sessionId: 'roleplay-2', nextCheckMinutes: 6
  }));
  assert.equal(decision.sessionId, 'roleplay-2');
  assert.equal(parsePassiveDecision(JSON.stringify({
    action: 'message', message: 'A message.', sessionId: '../invalid', nextCheckMinutes: 6
  })).sessionId, null);
});


test('passive autonomy reports missing AI readiness or external-processing consent', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.js'), 'utf8');
  assert.match(source, /Aster autonomy is waiting/);
  assert.match(source, /External AI processing consent is disabled/);
});
