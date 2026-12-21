'use strict';

require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');

function parseCsv(value) {
  return (value || '').split(',').map((item) => item.trim()).filter(Boolean);
}

function loadAccessFile(filePath = path.join(__dirname, '..', 'data', 'access-control.json')) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw new Error('Aster access-control settings could not be read. Refusing to fall back to environment access lists: ' + error.message);
  }
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('Aster access-control settings contain invalid JSON. Repair or move data/access-control.json before restarting; environment access lists were not used.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Aster access-control settings must be a JSON object. Environment access lists were not used.');
  }
  for (const key of ['authorisedUserIds', 'allowedGuildIds']) {
    if (Object.hasOwn(value, key) && !Array.isArray(value[key])) {
      throw new Error('Aster access-control setting ' + key + ' must be an array. Environment access lists were not used.');
    }
  }
  return {
    authorisedUserIds: Array.isArray(value.authorisedUserIds) ? value.authorisedUserIds.filter((id) => typeof id === 'string' && /^\d{17,20}$/.test(id)) : null,
    allowedGuildIds: Array.isArray(value.allowedGuildIds) ? value.allowedGuildIds.filter((id) => typeof id === 'string' && /^\d{17,20}$/.test(id)) : null
  };
}

function loadConfig() {
  const applicationId = process.env.DISCORD_APPLICATION_ID;
  const token = process.env.DISCORD_TOKEN;
  if (!applicationId) throw new Error('DISCORD_APPLICATION_ID is required.');
  if (!/^\d{17,20}$/.test(applicationId)) throw new Error('DISCORD_APPLICATION_ID must be a Discord snowflake.');

  const saved = loadAccessFile();
  const legacyAuthorisedUserIds = saved.authorisedUserIds || parseCsv(process.env.ALLOWED_USER_IDS);
  const ownerUserIds = parseCsv(process.env.OWNER_USER_IDS);
  if (ownerUserIds.length === 0 && legacyAuthorisedUserIds.length > 0) ownerUserIds.push(legacyAuthorisedUserIds[0]);
  // Allowlist enforcement is retired. Keep empty arrays for compatibility with existing services.
  const authorisedUserIds = [];
  const allowedGuildIds = [];

  return Object.freeze({
    token,
    applicationId,
    guildId: process.env.DISCORD_GUILD_ID || null,
    authorisedUserIds,
    ownerUserIds,
    allowedGuildIds,
    logLevel: process.env.LOG_LEVEL || 'info',
    aiProvider: String(process.env.AI_PROVIDER || 'openrouter').toLowerCase(),
    openRouterApiKey: String(process.env.OPENROUTER_API_KEY || '').trim(),
    aiExternalProcessingEnabled: process.env.AI_EXTERNAL_PROCESSING_ENABLED === 'true',
    aiEnabled: process.env.AI_ENABLED === 'true',
    aiDailyRequestLimit: Math.max(1, Math.min(50, Number(process.env.AI_DAILY_REQUEST_LIMIT) || 50)),
    aiPerMinuteRequestLimit: Math.max(1, Math.min(20, Number(process.env.AI_PER_MINUTE_REQUEST_LIMIT) || 20)),
    // Sub-quotas of the shared daily allowance; undefined keeps ledger
    // defaults, 0 disables that subdivision. See ai-usage-ledger.js.
    aiPerUserDailyLimit: process.env.AI_PER_USER_DAILY_LIMIT,
    aiPerGuildDailyLimit: process.env.AI_PER_GUILD_DAILY_LIMIT,
    aiPassiveDailyLimit: process.env.AI_PASSIVE_DAILY_LIMIT,
    aiOwnerReserveDaily: process.env.AI_OWNER_RESERVE_DAILY,
    passiveActivityEnabled: process.env.ASTER_PASSIVE_ACTIVITY !== '0',
    panicStop: process.env.ASTER_PANIC_STOP === '1',
    archiveRetentionDays: process.env.ASTER_ARCHIVE_RETENTION_DAYS,
    discordPresenceIntent: process.env.DISCORD_PRESENCE_INTENT === 'true'
  });
}

module.exports = { loadConfig, loadAccessFile };
