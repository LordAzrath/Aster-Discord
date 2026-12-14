'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadAccessFile } = require('../src/config');

test('missing access-control file permits the documented environment fallback', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-config-'));
  try {
    assert.deepEqual(loadAccessFile(path.join(directory, 'missing.json')), {});
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('valid access-control file filters malformed Discord IDs', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-config-'));
  const file = path.join(directory, 'access-control.json');
  try {
    fs.writeFileSync(file, JSON.stringify({
      authorisedUserIds: ['12345678901234567', 'not-an-id'],
      allowedGuildIds: ['98765432109876543', '']
    }));
    assert.deepEqual(loadAccessFile(file), {
      authorisedUserIds: ['12345678901234567'],
      allowedGuildIds: ['98765432109876543']
    });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('malformed or structurally invalid access-control files fail closed', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-config-'));
  const file = path.join(directory, 'access-control.json');
  try {
    fs.writeFileSync(file, '{not json');
    assert.throws(() => loadAccessFile(file), /invalid JSON.*environment access lists were not used/i);
    fs.writeFileSync(file, '[]');
    assert.throws(() => loadAccessFile(file), /must be a JSON object.*environment access lists were not used/i);
    fs.writeFileSync(file, JSON.stringify({ authorisedUserIds: 'not-an-array' }));
    assert.throws(() => loadAccessFile(file), /authorisedUserIds must be an array.*environment access lists were not used/i);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('Discord presence intent is opt-in and does not affect default startup configuration', () => {
  const key = 'DISCORD_PRESENCE_INTENT';
  const previous = process.env[key];
  const previousApplicationId = process.env.DISCORD_APPLICATION_ID;
  try {
    process.env.DISCORD_APPLICATION_ID = '12345678901234567';
    delete process.env[key];
    assert.equal(require('../src/config').loadConfig().discordPresenceIntent, false);
    process.env[key] = 'true';
    assert.equal(require('../src/config').loadConfig().discordPresenceIntent, true);
  } finally {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
    if (previousApplicationId === undefined) delete process.env.DISCORD_APPLICATION_ID;
    else process.env.DISCORD_APPLICATION_ID = previousApplicationId;
  }
});

test('free-model request limits cannot exceed the conservative provider allowance', () => {
  const keys = ['DISCORD_APPLICATION_ID', 'AI_PER_MINUTE_REQUEST_LIMIT', 'AI_DAILY_REQUEST_LIMIT', 'ALLOWED_USER_IDS', 'OWNER_USER_IDS', 'ALLOWED_GUILD_IDS'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    process.env.DISCORD_APPLICATION_ID = '12345678901234567';
    delete process.env.AI_PER_MINUTE_REQUEST_LIMIT;
    delete process.env.AI_DAILY_REQUEST_LIMIT;
    let config = require('../src/config').loadConfig();
    assert.equal(config.aiPerMinuteRequestLimit, 20);
    assert.equal(config.aiDailyRequestLimit, 50);
    process.env.AI_PER_MINUTE_REQUEST_LIMIT = '500';
    process.env.AI_DAILY_REQUEST_LIMIT = '10000';
    config = require('../src/config').loadConfig();
    assert.equal(config.aiPerMinuteRequestLimit, 20);
    assert.equal(config.aiDailyRequestLimit, 50);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
