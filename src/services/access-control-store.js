'use strict';

const fs = require('node:fs');
const path = require('node:path');

function createAccessControlStore({ config, storagePath = path.join(process.cwd(), 'data', 'access-control.json') } = {}) {
  if (!config || !Array.isArray(config.authorisedUserIds) || !Array.isArray(config.allowedGuildIds) || !Array.isArray(config.ownerUserIds)) {
    throw new TypeError('Aster access-control configuration is required.');
  }
  const file = path.resolve(storagePath);

  function validateList(value, label) {
    if (!Array.isArray(value) || value.length > 100 || value.some(id => typeof id !== 'string' || !/^\\d{17,20}$/.test(id)) || new Set(value).size !== value.length) {
      throw new Error(label + ' must be an array of up to 100 unique valid Discord IDs.');
    }
    return [...value];
  }

  function get() {
    return { authorisedUserIds: [...config.authorisedUserIds], allowedGuildIds: [...config.allowedGuildIds] };
  }

  function update(input = {}) {
    const users = validateList(input.authorisedUserIds ?? input.allowedUserIds, 'Allowed Users');
    const guilds = validateList(input.allowedGuildIds, 'Allowed Servers');
    if (!config.ownerUserIds.every(id => users.includes(String(id)))) {
      throw new Error('Every configured owner must remain in Allowed Users to prevent owner lockout.');
    }
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temporary = file + '.tmp-' + process.pid;
    try {
      fs.writeFileSync(temporary, JSON.stringify({ authorisedUserIds: users, allowedGuildIds: guilds }, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
      try { fs.chmodSync(temporary, 0o600); } catch {}
      fs.renameSync(temporary, file);
      try { fs.chmodSync(file, 0o600); } catch {}
      config.authorisedUserIds.splice(0, config.authorisedUserIds.length, ...users);
      config.allowedGuildIds.splice(0, config.allowedGuildIds.length, ...guilds);
      return { updated: true, ...get(), note: 'Changes apply immediately and persist across restarts.' };
    } catch (error) {
      try { fs.unlinkSync(temporary); } catch {}
      throw error;
    }
  }

  return Object.freeze({ get, update });
}

module.exports = { createAccessControlStore };
