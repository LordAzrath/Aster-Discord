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

test('legacy 15-per-minute default is upgraded to 60 while custom limits remain respected', () => {
  const keys = ['DISCORD_APPLICATION_ID', 'AI_PER_MINUTE_REQUEST_LIMIT', 'ALLOWED_USER_IDS', 'OWNER_USER_IDS', 'ALLOWED_GUILD_IDS'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    process.env.DISCORD_APPLICATION_ID = '12345678901234567';
    process.env.AI_PER_MINUTE_REQUEST_LIMIT = '15';
    assert.equal(require('../src/config').loadConfig().aiPerMinuteRequestLimit, 60);
    process.env.AI_PER_MINUTE_REQUEST_LIMIT = '30';
    assert.equal(require('../src/config').loadConfig().aiPerMinuteRequestLimit, 30);
    process.env.AI_PER_MINUTE_REQUEST_LIMIT = '120';
    assert.equal(require('../src/config').loadConfig().aiPerMinuteRequestLimit, 60);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
