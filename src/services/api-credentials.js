'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// Credential scopes are split by authority class (1.3.6.5). Legacy
// `propose` now means routine Discord writes only (send/reply/react/thread/
// own-message). Moderation, structure, Memory, Code and delivery each need
// their own scope; a generic propose credential can no longer execute them
// through auto-approval. The local MCP identity (Aster's own AI, and the
// channel Muse's owner-paired, guild-locked gateway calls through) and the
// owner Companion credentials are migrated to the full set. The generic REST
// credential deliberately stays read+propose.
const ROUTINE_SCOPES = Object.freeze(['read', 'propose']);
const OWNER_SCOPES = Object.freeze(['read', 'propose', 'routine', 'moderation', 'structure', 'memory', 'code', 'delivery', 'review', 'approve', 'reject']);
const AI_SCOPES = Object.freeze(['read', 'propose', 'routine', 'moderation', 'structure', 'memory', 'code', 'delivery']);

function ensureScopes(entry, scopes) {
  let changed = false;
  for (const scope of scopes) {
    if (!entry.scopes.includes(scope)) { entry.scopes.push(scope); changed = true; }
  }
  return changed;
}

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
    if (!value.muse) {
      // Master enable switch for the Muse gateway only. The actual Muse
      // credential is issued by the pairing flow into the muse-bridge store;
      // this hash matches no disclosed token.
      value.muse = { tokenHash: hashToken(createToken()), scopes: ['read', 'propose'], enabled: false };
      changed = true;
    } else {
      if (value.muse.token) {
        // Retire any legacy plaintext Muse token without writing it anywhere.
        value.muse.tokenHash = hashToken(createToken());
        delete value.muse.token;
        changed = true;
      }
      if (typeof value.muse.enabled !== 'boolean') {
        value.muse.enabled = false;
        changed = true;
      }
    }
    // Scope-split migration: owner/AI identities gain the authority-class
    // scopes they already exercised; generic REST is not upgraded.
    if (ensureScopes(value.companion, OWNER_SCOPES)) changed = true;
    if (ensureScopes(value.mcp, AI_SCOPES)) changed = true;
    if (!value.companionWindows) {
      const windowsToken = createToken();
      value.companionWindows = { tokenHash: hashToken(windowsToken), scopes: [...OWNER_SCOPES] };
      writePrivate(path.join(path.dirname(filePath), 'api-companion-windows-bootstrap'), windowsToken + '\n');
      changed = true;
    }
    if (value.companionWindows && ensureScopes(value.companionWindows, OWNER_SCOPES)) changed = true;
    if (changed) writePrivate(filePath, JSON.stringify(value, null, 2) + '\n');
    try { fs.chmodSync(filePath, 0o600); } catch { /* Best effort on filesystems without POSIX modes. */ }
    try { fs.chmodSync(path.dirname(filePath), 0o700); } catch { /* Best effort. */ }
    return value;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const companionToken = createToken();
  const companionWindowsToken = createToken();
  const credentials = {
    version: 2,
    mcp: { token: createToken(), scopes: [...AI_SCOPES] },
    rest: { token: createToken(), scopes: ['read', 'propose'] },
    companion: { tokenHash: hashToken(companionToken), scopes: [...OWNER_SCOPES] },
    companionWindows: { tokenHash: hashToken(companionWindowsToken), scopes: [...OWNER_SCOPES] },
    muse: { tokenHash: hashToken(createToken()), scopes: ['read', 'propose'], enabled: false }
  };
  writePrivate(filePath, JSON.stringify(credentials, null, 2) + '\n');
  writePrivate(bootstrapPath, companionToken + '\n');
  writePrivate(path.join(path.dirname(filePath), 'api-companion-windows-bootstrap'), companionWindowsToken + '\n');
  try { fs.chmodSync(path.dirname(filePath), 0o700); } catch { /* Best effort. */ }
  return credentials;
}

module.exports = { ensureApiCredentials, validateCredentials, hashToken, ROUTINE_SCOPES, OWNER_SCOPES, AI_SCOPES };
