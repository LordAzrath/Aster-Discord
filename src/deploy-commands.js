'use strict';

require('dotenv').config();

const { REST, Routes } = require('discord.js');
const { asterCommand } = require('./commands/aster');

async function main() {
  const token = process.env.DISCORD_TOKEN;
  const applicationId = process.env.DISCORD_APPLICATION_ID;
  const guildId = process.env.DISCORD_GUILD_ID;

  if (!token || !applicationId) {
    throw new Error('Set DISCORD_TOKEN and DISCORD_APPLICATION_ID before registering commands.');
  }

  const rest = new REST({ version: '10' }).setToken(token);
  const body = [asterCommand.toJSON()];
  const route = guildId
    ? Routes.applicationGuildCommands(applicationId, guildId)
    : Routes.applicationCommands(applicationId);

  await rest.put(route, { body });
  console.log(guildId
    ? `Registered Aster commands in guild ${guildId}.`
    : 'Registered Aster global commands. Global propagation may take time.');
}

main().catch((error) => {
  console.error('Command registration failed:', error);
  process.exitCode = 1;
});
