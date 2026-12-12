'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { MODEL_PROFILES } = require('./agent-intelligence');

function createModelProfileStore({ storagePath = path.join(process.cwd(), 'data', 'model-profile.json'), now = () => new Date(), allowPaidProfiles = process.env.AI_ENABLE_PAID_PROFILE === 'true' } = {}) {
  const target = path.resolve(storagePath);
  let warnedPaidProfileDisabled = false;
  const directory = path.dirname(target);

  function read() {
    let raw;
    try {
      const stat = fs.lstatSync(target);
      if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Model profile settings must be a regular file.');
      raw = fs.readFileSync(target, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return { profileId: 'architect1', updatedAt: null };
      throw error;
    }
    let value;
    try { value = JSON.parse(raw); } catch { throw new Error('Model profile settings contain invalid JSON. Repair data/model-profile.json before restarting.'); }
    const profileId = String(value?.profileId || '');
    if (!Object.hasOwn(MODEL_PROFILES, profileId)) throw new Error('Model profile settings contain an unsupported profile. Refusing to select a different model automatically.');
    if (MODEL_PROFILES[profileId].pricingTier === 'paid' && !allowPaidProfiles) {
      if (!warnedPaidProfileDisabled) {
        warnedPaidProfileDisabled = true;
        process.emitWarning('Paid Architect 2 is disabled. Aster is using the free-only Architect 1 profile; set AI_ENABLE_PAID_PROFILE=true only if you explicitly want paid inference.');
      }
      return { profileId: 'architect1', updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : null };
    }
    return { profileId, updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : null };
  }

  function set(profileId) {
    const id = String(profileId || '').toLowerCase();
    if (!Object.hasOwn(MODEL_PROFILES, id)) throw new Error('Unknown model profile: ' + id);
    if (MODEL_PROFILES[id].pricingTier === 'paid' && !allowPaidProfiles) throw new Error('Paid Architect 2 is disabled. The default is free-only; set AI_ENABLE_PAID_PROFILE=true only if you explicitly want paid inference.');
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const existingDir = fs.lstatSync(directory);
    if (existingDir.isSymbolicLink() || !existingDir.isDirectory()) throw new Error('Model profile directory must be a real directory.');
    if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) throw new Error('Model profile settings cannot be a symbolic link.');
    const value = { version: 1, profileId: id, updatedAt: now().toISOString() };
    const temporary = target + '.' + crypto.randomBytes(8).toString('hex') + '.tmp';
    const fd = fs.openSync(temporary, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(value, null, 2) + '\n', 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, target);
    try {
      const dirFd = fs.openSync(directory, 'r');
      try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
    } catch {}
    return read();
  }

  function get() {
    const value = read();
    return Object.freeze({ ...value, profile: MODEL_PROFILES[value.profileId] });
  }

  return Object.freeze({ get, set, filePath: target });
}

module.exports = { createModelProfileStore };
