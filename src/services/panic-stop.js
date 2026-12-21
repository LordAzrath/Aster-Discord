'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Owner panic stop (fix-list item 87 / 1.3.6.5 scope 9) and the passive
// activity kill switch (item 5). One persisted state file; every switch is
// independent so the owner can pause passive activity without stopping
// addressed chat, or stop everything autonomous while health/status and
// read-only routes keep working.
//
//   passive          - passive/autonomous model activity (guild events,
//                      non-addressed messages, idle reflection)
//   model            - all model calls through the agent runtime
//   deliveries       - scheduled Discord delivery firing
//   autonomousWrites - Discord/Memory/Code/delivery writes via the API
//                      (reads, health and status are never blocked)
//
// ASTER_PANIC_STOP=1 forces every switch on at startup regardless of the
// persisted file (the file is left untouched so removing the variable
// restores the previous state). ASTER_PASSIVE_ACTIVITY=0 forces passive off.
const SWITCHES = Object.freeze(['passive', 'model', 'deliveries', 'autonomousWrites']);

function createPanicStop({ storagePath = null, env = process.env, now = () => new Date() } = {}) {
  const filePath = storagePath ? path.resolve(storagePath) : null;
  let state = { passive: false, model: false, deliveries: false, autonomousWrites: false, updatedAt: null, updatedBy: null };
  if (filePath && fs.existsSync(filePath)) {
    if (fs.lstatSync(filePath).isSymbolicLink()) throw new Error('Panic-stop state cannot be a symbolic link.');
    let saved;
    try { saved = JSON.parse(fs.readFileSync(filePath, 'utf8')); }
    catch { throw new Error('Panic-stop state file is invalid JSON; it was not overwritten.'); }
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Panic-stop state file has an unsupported format.');
    for (const key of SWITCHES) state[key] = saved[key] === true;
    state.updatedAt = typeof saved.updatedAt === 'string' ? saved.updatedAt : null;
    state.updatedBy = typeof saved.updatedBy === 'string' ? saved.updatedBy.slice(0, 80) : null;
  }
  const forcedAll = String(env.ASTER_PANIC_STOP || '') === '1';
  const forcedPassive = String(env.ASTER_PASSIVE_ACTIVITY || '') === '0';

  function persist() {
    if (!filePath) return;
    fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
    if (fs.existsSync(filePath) && fs.lstatSync(filePath).isSymbolicLink()) throw new Error('Panic-stop state cannot be a symbolic link.');
    const temporary = filePath + '.' + process.pid + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify(state, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    try { fs.renameSync(temporary, filePath); }
    catch (error) { try { fs.unlinkSync(temporary); } catch {} throw error; }
    if (process.platform !== 'win32') { try { fs.chmodSync(filePath, 0o600); } catch {} }
  }

  function isStopped(switchName) {
    if (!SWITCHES.includes(switchName)) throw new Error('Unknown panic-stop switch: ' + switchName);
    if (forcedAll) return true;
    if (switchName === 'passive' && forcedPassive) return true;
    // A full model stop also stops passive activity, which is model-driven.
    if (switchName === 'passive' && state.model) return true;
    return state[switchName] === true;
  }

  function getStatus() {
    const stopped = {};
    for (const key of SWITCHES) stopped[key] = isStopped(key);
    return Object.freeze({
      ...stopped,
      anyStopped: SWITCHES.some(key => stopped[key]),
      allStopped: SWITCHES.every(key => stopped[key]),
      forcedByEnvironment: forcedAll || forcedPassive,
      updatedAt: state.updatedAt,
      updatedBy: state.updatedBy
    });
  }

  function set(patch = {}, { actor = 'owner' } = {}) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Panic-stop update must be an object.');
    const next = { ...state };
    if (patch.all !== undefined) {
      if (typeof patch.all !== 'boolean') throw new Error('Panic-stop "all" must be true or false.');
      for (const key of SWITCHES) next[key] = patch.all;
    }
    for (const key of SWITCHES) {
      if (patch[key] === undefined) continue;
      if (typeof patch[key] !== 'boolean') throw new Error('Panic-stop "' + key + '" must be true or false.');
      next[key] = patch[key];
    }
    next.updatedAt = now().toISOString();
    next.updatedBy = String(actor || 'owner').slice(0, 80);
    state = next;
    persist();
    return getStatus();
  }

  return Object.freeze({ isStopped, getStatus, set, switches: SWITCHES });
}

module.exports = { createPanicStop, PANIC_STOP_SWITCHES: SWITCHES };
