'use strict';

// Muse bridge pairing/credential store.
//
// Security model:
// - Pairing is started only by the authenticated owner (Companion/dashboard).
//   It issues a one-time, short-lived, high-entropy code that is stored only
//   as a salted SHA-256 hash, is bound to one Discord guild, allows a small
//   number of redemption attempts, and is invalidated by regenerating.
// - Redeeming the code issues a revocable bearer credential. Only its
//   SHA-256 hash is stored; the plaintext is returned exactly once to the
//   pairing client and is never logged or persisted.
// - The owner can pause writes, pause all Muse access, or revoke the
//   credential at any time (kill switch). Every write tool call is audited.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SNOWFLAKE = /^\d{17,20}$/;
const PAIRING_TTL_MS = 5 * 60 * 1000;
const MAX_PAIRING_ATTEMPTS = 5;
const MAX_AUDIT_ENTRIES = 500;
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_IDEMPOTENCY_ENTRIES = 200;
// Crockford base32 without ambiguous characters.
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function timingSafeEqualHex(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}

function normalizeCode(code) {
  // Forgiving transcription: case, dashes and whitespace are ignored, and
  // the Crockford look-alikes O/I/L map to 0/1/1. Generated codes never
  // contain I/L/O/U, so this cannot change a stored credential hash.
  return String(code || '').toUpperCase().replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0').replace(/[IL]/g, '1');
}

const AUTH_FAILURE_REASONS = Object.freeze([
  'no_pairing_active', 'expired', 'mismatch', 'malformed_token', 'paused', 'revoked'
]);

function isPairingCodeLike(token) {
  return normalizeCode(token).length === 20;
}

function emptyAuthDiagnostics() {
  return { lastFailureAt: null, lastFailureReason: null, failureCount: 0, lastSuccessAt: null };
}

function loadAuthDiagnostics(value) {
  const empty = emptyAuthDiagnostics();
  if (!value || typeof value !== 'object') return empty;
  return {
    lastFailureAt: typeof value.lastFailureAt === 'string' ? value.lastFailureAt : null,
    lastFailureReason: AUTH_FAILURE_REASONS.includes(value.lastFailureReason) ? value.lastFailureReason : null,
    failureCount: Number.isInteger(value.failureCount) && value.failureCount >= 0 ? value.failureCount : 0,
    lastSuccessAt: typeof value.lastSuccessAt === 'string' ? value.lastSuccessAt : null
  };
}

function createMuseBridge({
  storagePath = path.join(__dirname, '..', '..', 'data', 'muse-bridge.json'),
  now = () => Date.now(),
  randomBytes = (size) => crypto.randomBytes(size)
} = {}) {
  let state = load();
  let loadedStamp = stamp();

  function stamp() {
    try { const stat = fs.statSync(storagePath); return stat.mtimeMs + ':' + stat.size; }
    catch { return 'missing'; }
  }

  // Owner controls also run as separate processes (Aster Muse Pair/Pause/
  // Revoke, Companion dispatch). Reload when the state file changed on disk
  // so pairing, pause and revoke take effect in the running Aster process
  // immediately, without a restart.
  function reloadIfChanged() {
    const current = stamp();
    if (current !== loadedStamp) {
      state = load();
      loadedStamp = current;
    }
  }

  function load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(storagePath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        return {
          version: 1,
          guildId: SNOWFLAKE.test(String(parsed.guildId || '')) ? String(parsed.guildId) : null,
          pairing: parsed.pairing && typeof parsed.pairing === 'object' ? parsed.pairing : null,
          credential: parsed.credential && typeof parsed.credential === 'object' ? parsed.credential : null,
          pausedWrites: parsed.pausedWrites === true,
          pausedAll: parsed.pausedAll === true,
          revokedAt: typeof parsed.revokedAt === 'string' ? parsed.revokedAt : null,
          audit: Array.isArray(parsed.audit) ? parsed.audit.slice(-MAX_AUDIT_ENTRIES) : [],
          idempotency: parsed.idempotency && typeof parsed.idempotency === 'object' ? parsed.idempotency : {},
          // Optional since 1.3.6.5; older state files simply have no
          // diagnostics yet and keep working unchanged.
          authDiagnostics: loadAuthDiagnostics(parsed.authDiagnostics)
        };
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('Muse bridge state could not be read.');
    }
    return { version: 1, guildId: null, pairing: null, credential: null, pausedWrites: false, pausedAll: false, revokedAt: null, audit: [], idempotency: {}, authDiagnostics: emptyAuthDiagnostics() };
  }

  function save() {
    fs.mkdirSync(path.dirname(storagePath), { recursive: true, mode: 0o700 });
    const temporary = storagePath + '.' + process.pid + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify(state, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    try { fs.chmodSync(temporary, 0o600); } catch { /* Best effort without POSIX modes. */ }
    fs.renameSync(temporary, storagePath);
    loadedStamp = stamp();
  }

  // Secret-free auth diagnostics: only a reason category, a timestamp and
  // counters are ever stored. Codes and tokens are never recorded here.
  function noteAuthFailure(reason) {
    if (!AUTH_FAILURE_REASONS.includes(reason)) return;
    state.authDiagnostics.lastFailureAt = new Date(now()).toISOString();
    state.authDiagnostics.lastFailureReason = reason;
    state.authDiagnostics.failureCount += 1;
  }

  function noteAuthSuccess() {
    state.authDiagnostics.lastSuccessAt = new Date(now()).toISOString();
  }

  function recordAuthFailure(reason) {
    reloadIfChanged();
    if (!AUTH_FAILURE_REASONS.includes(reason)) return status();
    noteAuthFailure(reason);
    save();
    return status();
  }

  function generateCode() {
    // 20 Crockford characters from 100 bits of randomness, grouped for reading.
    const bytes = randomBytes(13);
    let bits = 0n;
    for (const byte of bytes) bits = (bits << 8n) | BigInt(byte);
    let raw = '';
    for (let index = 0; index < 20; index += 1) {
      raw = CODE_ALPHABET[Number(bits & 31n)] + raw;
      bits >>= 5n;
    }
    return raw.replace(/(.{4})(?=.)/g, '$1-');
  }

  function startPairing({ guildId }) {
    reloadIfChanged();
    const id = String(guildId || '');
    if (!SNOWFLAKE.test(id)) throw new Error('A valid Discord server ID is required to start Muse pairing.');
    const code = generateCode();
    const salt = randomBytes(16).toString('hex');
    state.guildId = id;
    state.pairing = {
      salt,
      codeHash: sha256(salt + ':' + normalizeCode(code)),
      guildId: id,
      createdAt: new Date(now()).toISOString(),
      expiresAt: now() + PAIRING_TTL_MS,
      attempts: 0
    };
    save();
    return { code, guildId: id, expiresAt: new Date(state.pairing.expiresAt).toISOString(), ttlSeconds: PAIRING_TTL_MS / 1000 };
  }

  function cancelPairing() {
    reloadIfChanged();
    state.pairing = null;
    save();
    return status();
  }

  function redeemPairing({ code, clientName = 'Muse' } = {}) {
    reloadIfChanged();
    const pairing = state.pairing;
    if (!pairing) {
      noteAuthFailure(state.revokedAt && !state.credential ? 'revoked' : 'no_pairing_active');
      save();
      const error = new Error('No Muse pairing is active. Start pairing in Aster Companion or the dashboard first.');
      error.status = 409;
      throw error;
    }
    if (now() > pairing.expiresAt) {
      state.pairing = null;
      noteAuthFailure('expired');
      save();
      const error = new Error('The Muse pairing code has expired. Generate a new code and try again.');
      error.status = 410;
      throw error;
    }
    const candidate = sha256(pairing.salt + ':' + normalizeCode(code));
    if (!timingSafeEqualHex(candidate, pairing.codeHash)) {
      pairing.attempts += 1;
      if (pairing.attempts >= MAX_PAIRING_ATTEMPTS) state.pairing = null;
      noteAuthFailure(isPairingCodeLike(code) ? 'mismatch' : 'malformed_token');
      save();
      const error = new Error('The Muse pairing code is incorrect.');
      error.status = 401;
      throw error;
    }
    const token = randomBytes(32).toString('hex');
    state.guildId = pairing.guildId;
    state.pairing = null;
    state.credential = {
      tokenHash: sha256(token),
      clientName: String(clientName || 'Muse').slice(0, 60),
      guildId: state.guildId,
      createdAt: new Date(now()).toISOString(),
      lastUsedAt: null
    };
    state.pausedWrites = false;
    state.revokedAt = null;
    state.pausedAll = false;
    noteAuthSuccess();
    audit({ tool: 'muse.pairing.redeem', ok: true, summary: 'Muse credential issued for paired guild.' });
    save();
    return { token, guildId: state.guildId, clientName: state.credential.clientName };
  }

  function authenticate(token) {
    reloadIfChanged();
    if (typeof token !== 'string' || !token.trim()) {
      noteAuthFailure('malformed_token');
      save();
      return null;
    }
    const trimmed = token.trim();
    const codeLike = isPairingCodeLike(trimmed);
    const hexLike = /^[a-f0-9]{64}$/i.test(trimmed);
    if (!codeLike && !hexLike) {
      noteAuthFailure('malformed_token');
      save();
      return null;
    }
    // Existing credential first, so a still-valid credential keeps working
    // (and does not consume pairing attempts) while a new pairing is active.
    if (state.credential) {
      const candidate = hexLike
        ? sha256(trimmed.toLowerCase())
        : sha256('pairing-code:' + normalizeCode(trimmed));
      if (timingSafeEqualHex(candidate, state.credential.tokenHash)) {
        state.credential.lastUsedAt = new Date(now()).toISOString();
        noteAuthSuccess();
        save();
        return { clientName: state.credential.clientName, guildId: state.credential.guildId };
      }
    }
    // A pairing code presented as the bearer credential (the Muse secure
    // connection flow, where the owner enters the code on a hosted page) is
    // promoted to the stored credential on first use within its expiry
    // window. The code has ~100 bits of entropy, is stored only as a hash,
    // and remains revocable/pausable like any issued credential.
    if (state.pairing && now() <= state.pairing.expiresAt) {
      const candidate = sha256(state.pairing.salt + ':' + normalizeCode(trimmed));
      if (timingSafeEqualHex(candidate, state.pairing.codeHash)) {
        state.guildId = state.pairing.guildId;
        state.credential = {
          tokenHash: sha256('pairing-code:' + normalizeCode(trimmed)),
          clientName: 'Muse',
          guildId: state.guildId,
          createdAt: new Date(now()).toISOString(),
          lastUsedAt: new Date(now()).toISOString()
        };
        state.pairing = null;
        state.pausedWrites = false;
        state.revokedAt = null;
        state.pausedAll = false;
        noteAuthSuccess();
        audit({ tool: 'muse.pairing.promote', ok: true, summary: 'Pairing code promoted to Muse credential on first use.' });
        save();
        return { clientName: state.credential.clientName, guildId: state.credential.guildId };
      }
      // A code-shaped bearer that does not match the active pairing counts
      // towards the same attempt limit as POST /muse/pair redemption.
      if (codeLike) {
        state.pairing.attempts += 1;
        if (state.pairing.attempts >= MAX_PAIRING_ATTEMPTS) state.pairing = null;
        noteAuthFailure('mismatch');
        save();
        return null;
      }
    }
    if (state.pairing && now() > state.pairing.expiresAt) {
      state.pairing = null;
      noteAuthFailure('expired');
      save();
      return null;
    }
    if (!state.credential) {
      noteAuthFailure(state.revokedAt ? 'revoked' : 'no_pairing_active');
      save();
      return null;
    }
    noteAuthFailure('mismatch');
    save();
    return null;
  }

  function revoke() {
    reloadIfChanged();
    state.credential = null;
    state.pairing = null;
    state.revokedAt = new Date(now()).toISOString();
    audit({ tool: 'muse.credential.revoke', ok: true, summary: 'Muse credential revoked by owner.' });
    save();
    return status();
  }

  function setPaused({ writes = null, all = null } = {}) {
    reloadIfChanged();
    if (writes !== null) state.pausedWrites = writes === true;
    if (all !== null) state.pausedAll = all === true;
    audit({ tool: 'muse.pause', ok: true, summary: 'pausedWrites=' + state.pausedWrites + ' pausedAll=' + state.pausedAll });
    save();
    return status();
  }

  function audit({ tool, ok, summary = '' }) {
    state.audit.push({
      at: new Date(now()).toISOString(),
      tool: String(tool || 'unknown').slice(0, 80),
      ok: ok === true,
      summary: String(summary || '').slice(0, 300)
    });
    if (state.audit.length > MAX_AUDIT_ENTRIES) state.audit.splice(0, state.audit.length - MAX_AUDIT_ENTRIES);
  }

  function recordAudit(entry) {
    reloadIfChanged();
    audit(entry);
    save();
  }

  function getIdempotent(key) {
    reloadIfChanged();
    const entry = state.idempotency[String(key || '')];
    if (!entry) return null;
    if (now() - entry.at > IDEMPOTENCY_TTL_MS) {
      delete state.idempotency[String(key)];
      save();
      return null;
    }
    return entry.result;
  }

  function setIdempotent(key, result) {
    reloadIfChanged();
    const id = String(key || '');
    if (!id) return;
    state.idempotency[id] = { at: now(), result };
    const keys = Object.keys(state.idempotency);
    if (keys.length > MAX_IDEMPOTENCY_ENTRIES) {
      keys.sort((a, b) => state.idempotency[a].at - state.idempotency[b].at)
        .slice(0, keys.length - MAX_IDEMPOTENCY_ENTRIES)
        .forEach((old) => delete state.idempotency[old]);
    }
    save();
  }

  function status() {
    reloadIfChanged();
    return {
      paired: Boolean(state.credential),
      guildId: state.guildId,
      clientName: state.credential?.clientName || null,
      credentialCreatedAt: state.credential?.createdAt || null,
      lastUsedAt: state.credential?.lastUsedAt || null,
      pairingActive: Boolean(state.pairing && now() <= state.pairing.expiresAt),
      pairingExpiresAt: state.pairing ? new Date(state.pairing.expiresAt).toISOString() : null,
      pausedWrites: state.pausedWrites,
      pausedAll: state.pausedAll,
      revokedAt: state.revokedAt || null,
      auditCount: state.audit.length,
      authDiagnostics: {
        lastFailureAt: state.authDiagnostics.lastFailureAt,
        lastFailureReason: state.authDiagnostics.lastFailureReason,
        failureCount: state.authDiagnostics.failureCount,
        lastSuccessAt: state.authDiagnostics.lastSuccessAt,
        pairingAttemptsRemaining: state.pairing && now() <= state.pairing.expiresAt
          ? Math.max(0, MAX_PAIRING_ATTEMPTS - (Number(state.pairing.attempts) || 0))
          : null
      }
    };
  }

  return Object.freeze({
    startPairing,
    cancelPairing,
    redeemPairing,
    authenticate,
    revoke,
    setPaused,
    recordAudit,
    recordAuthFailure,
    getIdempotent,
    setIdempotent,
    status,
    getAudit: (limit = 100) => { reloadIfChanged(); return state.audit.slice(-Math.min(Math.max(Number(limit) || 100, 1), MAX_AUDIT_ENTRIES)).map((entry) => ({ ...entry })); },
    get guildId() { reloadIfChanged(); return state.guildId; },
    get pausedWrites() { reloadIfChanged(); return state.pausedWrites; },
    get pausedAll() { reloadIfChanged(); return state.pausedAll; }
  });
}

module.exports = { createMuseBridge, normalizeCode, PAIRING_TTL_MS, MAX_PAIRING_ATTEMPTS, AUTH_FAILURE_REASONS };
