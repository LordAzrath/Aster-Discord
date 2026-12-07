'use strict';

require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');

function parseCsv(value) {
  return (value || '').split(',').map((item) => item.trim()).filter(Boolean);
}

function loadAccessFile() {
  try {
    const file = path.join(__dirname, '..', 'data', 'access-control.json');
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      authorisedUserIds: Array.isArray(value.authorisedUserIds) ? value.authorisedUserIds.filter((id) => /^\d{17,20}$/.test(id)) : null,
      allowedGuildIds: Array.isArray(value.allowedGuildIds) ? value.allowedGuildIds.filter((id) => /^\d{17,20}$/.test(id)) : null
    };
  } catch { return {}; }
}

function loadConfig() {
  const applicationId = process.env.DISCORD_APPLICATION_ID;
  const token = process.env.DISCORD_TOKEN;
  if (!applicationId) throw new Error('DISCORD_APPLICATION_ID is required.');
  if (!/^\d{17,20}$/.test(applicationId)) throw new Error('DISCORD_APPLICATION_ID must be a Discord snowflake.');

  const saved = loadAccessFile();
  const authorisedUserIds = saved.authorisedUserIds || parseCsv(process.env.ALLOWED_USER_IDS);
  const allowedGuildIds = saved.allowedGuildIds || parseCsv(process.env.ALLOWED_GUILD_IDS);
  const ownerUserIds = parseCsv(process.env.OWNER_USER_IDS);
  if (ownerUserIds.length === 0 && authorisedUserIds.length > 0) ownerUserIds.push(authorisedUserIds[0]);

  return Object.freeze({
    token,
    applicationId,
    guildId: process.env.DISCORD_GUILD_ID || null,
    authorisedUserIds,
    ownerUserIds,
    allowedGuildIds,
    logLevel: process.env.LOG_LEVEL || 'info',
    aiProvider: process.env.AI_PROVIDER || 'mock'
  });
}

module.exports = { loadConfig };
