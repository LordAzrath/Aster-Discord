'use strict';

require('dotenv').config();

function parseCsv(value) {
  return (value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function loadConfig() {
  const applicationId = process.env.DISCORD_APPLICATION_ID;
  const token = process.env.DISCORD_TOKEN;

  if (!applicationId) {
    throw new Error('DISCORD_APPLICATION_ID is required.');
  }

  if (!/^\d{17,20}$/.test(applicationId)) {
    throw new Error('DISCORD_APPLICATION_ID must be a Discord snowflake.');
  }

  return Object.freeze({
    token,
    applicationId,
    guildId: process.env.DISCORD_GUILD_ID || null,
    authorisedUserIds: parseCsv(process.env.ALLOWED_USER_IDS),
    allowedGuildIds: parseCsv(process.env.ALLOWED_GUILD_IDS),
    logLevel: process.env.LOG_LEVEL || 'info',
    aiProvider: process.env.AI_PROVIDER || 'mock'
  });
}

module.exports = { loadConfig };
