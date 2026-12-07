'use strict';

const {
  Client,
  Events,
  GatewayIntentBits,
  MessageFlags
} = require('discord.js');
const { loadConfig } = require('./config');

const config = loadConfig();

if (!config.token) {
  throw new Error('DISCORD_TOKEN is missing. Set it as an environment secret; never commit it.');
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

function isAuthorised(interaction) {
  if (config.authorisedUserIds.length === 0) return false;
  if (!config.authorisedUserIds.includes(interaction.user.id)) return false;

  if (config.allowedGuildIds.length > 0) {
    if (!interaction.guildId || !config.allowedGuildIds.includes(interaction.guildId)) {
      return false;
    }
  }

  return true;
}

client.once(Events.ClientReady, (readyClient) => {
  console.log(`Aster connected as ${readyClient.user.tag}`);
  console.log(`AI provider mode: ${config.aiProvider} (no model calls in this build)`);
  if (config.authorisedUserIds.length === 0) {
    console.warn('No authorised users configured. Commands will be denied until ALLOWED_USER_IDS is set.');
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'aster') return;

  // Acknowledge immediately so Discord's 3-second interaction deadline is met.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (!isAuthorised(interaction)) {
    await interaction.editReply({
      content: 'Aster is not enabled for your account or this server.'
    });
    return;
  }

  const subcommand = interaction.options.getSubcommand();

  if (subcommand === 'ping') {
    await interaction.editReply({
      content: `Pong. Aster is connected. Gateway latency: ${client.ws.ping} ms.`
    });
    return;
  }

  if (subcommand === 'about') {
    await interaction.editReply({
      content: [
        '**Aster — Discord Agent**',
        'Status: connected',
        'Conversation engine: not configured',
        'Memory: not configured',
        'Mode: safe shell; no external AI API calls are made.'
      ].join('\n')
    });
  }
});

client.on(Events.Error, (error) => {
  console.error('Discord client error:', error);
});

process.on('unhandledRejection', (error) => {
  console.error('Unhandled promise rejection:', error);
});

process.on('SIGINT', () => {
  console.log('Shutting down Aster...');
  client.destroy();
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('Shutting down Aster...');
  client.destroy();
  process.exit(0);
});

client.login(config.token);
