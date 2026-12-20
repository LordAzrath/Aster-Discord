'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function createToken() {
  return crypto.randomBytes(32).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function writePrivate(filePath, value) {
  const temporary = filePath + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, value, { mode: 0o600, flag: 'wx' });
  fs.chmodSync(temporary, 0o600);
  fs.renameSync(temporary, filePath);
}

function validateCredentials(value) {
  if (!value || typeof value !== 'object') throw new Error('API credentials file is invalid.');
  const mcp = value.mcp;
  const rest = value.rest;
  const companion = value.companion;
  const companionWindows = value.companionWindows;
  if (!mcp || typeof mcp.token !== 'string' || !/^[a-f0-9]{64}$/.test(mcp.token) || !Array.isArray(mcp.scopes)) {
    throw new Error('API credentials file is invalid.');
  }
  if (rest && (typeof rest.token !== 'string' || !/^[a-f0-9]{64}$/.test(rest.token) || !Array.isArray(rest.scopes))) throw new Error('API credentials file is invalid.');
  const hasLegacyToken = typeof companion?.token === 'string' && /^[a-f0-9]{64}$/.test(companion.token);
  const hasHash = typeof companion?.tokenHash === 'string' && /^[a-f0-9]{64}$/.test(companion.tokenHash);
  if (!companion || (!hasLegacyToken && !hasHash) || !Array.isArray(companion.scopes)) {
    throw new Error('API credentials file is invalid.');
  }
  if (companionWindows && (typeof companionWindows.tokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(companionWindows.tokenHash) || !Array.isArray(companionWindows.scopes))) throw new Error('Windows Companion credentials are invalid.');
  if (value.muse) {
    const museHasToken = typeof value.muse.token === 'string' && /^[a-f0-9]{64}$/.test(value.muse.token);
    const museHasHash = typeof value.muse.tokenHash === 'string' && /^[a-f0-9]{64}$/.test(value.muse.tokenHash);
    if ((!museHasToken && !museHasHash) || !Array.isArray(value.muse.scopes)) throw new Error('Muse credentials are invalid.');
    if (value.muse.enabled !== undefined && typeof value.muse.enabled !== 'boolean') throw new Error('Muse enabled state is invalid.');
  }
  return value;
}

function ensureApiCredentials(
  filePath = path.join(__dirname, '..', '..', 'data', 'api-credentials.json'),
  bootstrapPath = path.join(path.dirname(filePath), 'api-companion-bootstrap')
) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  try {
    const value = validateCredentials(JSON.parse(fs.readFileSync(filePath, 'utf8')));
    let changed = false;
    if (value.companion.token) {
      const legacyToken = value.companion.token;
      value.companion.tokenHash = hashToken(legacyToken);
      delete value.companion.token;
      if (!fs.existsSync(bootstrapPath)) writePrivate(bootstrapPath, legacyToken + '\n');
      changed = true;
    }
    if (!value.rest) {
      value.rest = { token: createToken(), scopes: ['read', 'propose'] };
      changed = true;
    }
    const museBootstrapPath = path.join(path.dirname(filePath), 'api-muse-bootstrap');
    if (!value.muse) {
      const museToken = createToken();
      value.muse = { tokenHash: hashToken(museToken), scopes: ['read', 'propose'], enabled: false };
      writePrivate(museBootstrapPath, museToken + '\n');
      changed = true;
    } else {
      if (value.muse.token) {
        const legacyMuseToken = value.muse.token;
        value.muse.tokenHash = hashToken(legacyMuseToken);
        delete value.muse.token;
        if (!fs.existsSync(museBootstrapPath)) writePrivate(museBootstrapPath, legacyMuseToken + '\n');
        changed = true;
      } else if (!fs.existsSync(museBootstrapPath)) {
        const museToken = createToken();
        value.muse.tokenHash = hashToken(museToken);
        writePrivate(museBootstrapPath, museToken + '\n');
        changed = true;
      }
      if (typeof value.muse.enabled !== 'boolean') {
        value.muse.enabled = false;
        changed = true;
      }
    }
    if (!value.companion.scopes.includes('review')) {
      value.companion.scopes.push('review');
      changed = true;
    }
    if (!value.companion.scopes.includes('propose')) {
      value.companion.scopes.push('propose');
      changed = true;
    }
    if (!value.companionWindows) {
      const windowsToken = createToken();
      value.companionWindows = { tokenHash: hashToken(windowsToken), scopes: ['read', 'review', 'approve', 'reject'] };
      writePrivate(path.join(path.dirname(filePath), 'api-companion-windows-bootstrap'), windowsToken + '\n');
      changed = true;
    }
    if (changed) writePrivate(filePath, JSON.stringify(value, null, 2) + '\n');
    try { fs.chmodSync(filePath, 0o600); } catch { /* Best effort on filesystems without POSIX modes. */ }
    try { fs.chmodSync(path.dirname(filePath), 0o700); } catch { /* Best effort. */ }
    return value;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const companionToken = createToken();
  const companionWindowsToken = createToken();
  const museToken = createToken();
  const credentials = {
    version: 2,
    mcp: { token: createToken(), scopes: ['read', 'propose'] },
    rest: { token: createToken(), scopes: ['read', 'propose'] },
    companion: { tokenHash: hashToken(companionToken), scopes: ['read', 'propose', 'review', 'approve', 'reject'] },
    companionWindows: { tokenHash: hashToken(companionWindowsToken), scopes: ['read', 'review', 'approve', 'reject'] },
    muse: { tokenHash: hashToken(museToken), scopes: ['read', 'propose'], enabled: false }
  };
  writePrivate(filePath, JSON.stringify(credentials, null, 2) + '\n');
  writePrivate(bootstrapPath, companionToken + '\n');
  writePrivate(path.join(path.dirname(filePath), 'api-companion-windows-bootstrap'), companionWindowsToken + '\n');
  writePrivate(path.join(path.dirname(filePath), 'api-muse-bootstrap'), museToken + '\n');
  try { fs.chmodSync(path.dirname(filePath), 0o700); } catch { /* Best effort. */ }
  return credentials;
}

module.exports = { ensureApiCredentials, validateCredentials, hashToken };
