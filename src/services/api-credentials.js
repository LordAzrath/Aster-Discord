'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function createToken() {
  return crypto.randomBytes(32).toString('hex');
}

function validateCredentials(value) {
  if (!value || typeof value !== 'object') throw new Error('API credentials file is invalid.');
  for (const name of ['mcp', 'companion']) {
    const entry = value[name];
    if (!entry || typeof entry.token !== 'string' || !/^[a-f0-9]{64}$/.test(entry.token) || !Array.isArray(entry.scopes)) {
      throw new Error('API credentials file is invalid.');
    }
  }
  return value;
}

function ensureApiCredentials(filePath = path.join(__dirname, '..', '..', 'data', 'api-credentials.json')) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  try {
    const value = validateCredentials(JSON.parse(fs.readFileSync(filePath, 'utf8')));
    if (!value.companion.scopes.includes('review')) {
      value.companion.scopes.push('review');
      const temporary = filePath + '.' + process.pid + '.tmp';
      fs.writeFileSync(temporary, JSON.stringify(value, null, 2) + '\\n', { mode: 0o600, flag: 'wx' });
      fs.chmodSync(temporary, 0o600);
      fs.renameSync(temporary, filePath);
    }
    try { fs.chmodSync(filePath, 0o600); } catch { /* Best effort on filesystems without POSIX modes. */ }
    return value;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const credentials = {
    version: 1,
    mcp: { token: createToken(), scopes: ['read', 'propose'] },
    companion: { token: createToken(), scopes: ['read', 'review', 'approve', 'reject'] }
  };
  const temporary = filePath + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(credentials, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  fs.chmodSync(temporary, 0o600);
  fs.renameSync(temporary, filePath);
  try { fs.chmodSync(path.dirname(filePath), 0o700); } catch { /* Best effort. */ }
  return credentials;
}

module.exports = { ensureApiCredentials, validateCredentials };
