'use strict';

const {
  Client,
  Events,
  GatewayIntentBits,
  Partials,
  MessageFlags,
  PermissionFlagsBits
} = require('discord.js');
const { loadConfig } = require('./config');
const readline = require('node:readline');
const { startDashboard } = require('./dashboard');
const { startApiServer } = require('./api-server');
const { createDiscordService } = require('./services/discord-service');
const { createEventEngine } = require('./services/event-engine');
const { classifyIncomingMessage } = require('./services/message-event-router');

const activity = [];
const replyTargetCache = new Map();

const config = loadConfig();
const eventEngine = createEventEngine();

if (!config.token) {
  throw new Error('DISCORD_TOKEN is missing. Set it as an environment secret; never commit it.');
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.MessageContent
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction]
});
const discordService = createDiscordService({ client, config });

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

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`Aster connected as ${readyClient.user.tag}`);
  eventEngine.publish({ source: 'gateway', category: 'connection', severity: 'success', title: 'Aster is online', body: 'Aster has connected to Discord and is ready.', notify: true, dedupeKey: 'gateway-ready:' + Math.floor(Date.now() / 30000) });
  for (const guildId of config.allowedGuildIds) {
    try { const guild = await client.guilds.fetch(guildId); await guild.channels.fetch(); }
    catch (error) { console.warn('Could not hydrate channels for allowlisted server ' + guildId + ': ' + error.message); }
  }
  console.log(`AI provider mode: ${config.aiProvider} (no model calls in this build)`);
  if (config.authorisedUserIds.length === 0) {
    console.warn('No authorised users configured. Commands will be denied until ALLOWED_USER_IDS is set.');
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'aster') return;

  try {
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
    eventEngine.publish({ id: 'ping:' + interaction.id, source: 'discord', category: 'diagnostic', severity: 'success', title: 'Aster ping test', body: 'The /aster ping command reached Aster successfully.', dedupeKey: 'ping:' + interaction.id });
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
  } catch (error) {
    console.error('Slash command failed:', error);
    eventEngine.publish({ source: 'discord', category: 'error', severity: 'error', title: 'Slash command failed', body: 'Aster could not complete the /aster command. Check the Activity Centre and service logs.', dedupeKey: 'interaction-error:' + interaction.id });
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply({ content: 'Aster encountered an internal error while handling that command.' }).catch(() => {});
    } else {
      await interaction.reply({ content: 'Aster encountered an internal error while handling that command.', flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  }
});




// Reaction activity is deliberately scoped to allowlisted guilds. Fetch partial
// objects on demand so reactions on older, uncached messages are still visible.
client.on(Events.MessageReactionAdd, async (reaction, user) => {
  try {
    if (user.bot) return;
    if (reaction.partial) await reaction.fetch();
    const message = reaction.message;
    if (!message.guild || !config.allowedGuildIds.includes(message.guild.id)) return;
    const emoji = reaction.emoji.id ? '<:' + reaction.emoji.name + ':' + reaction.emoji.id + '>' : reaction.emoji.name;
    console.log('Reaction added: ' + user.username + ' reacted ' + emoji + ' to message ' + message.id + ' in #' + (message.channel.name || 'channel'));
    if (message.author?.id === client.user.id) eventEngine.publish({ id: 'reaction:' + message.id + ':' + user.id + ':' + emoji, source: 'discord', category: 'reaction', severity: 'info', title: 'Reaction to Aster message', body: user.username + ' reacted ' + emoji + ' to Aster in #' + (message.channel.name || 'channel') + '.', guildName: message.guild.name, channelName: message.channel.name || 'channel', channelId: message.channel.id, messageId: message.id, dedupeKey: 'reaction:' + message.id + ':' + user.id + ':' + emoji });
    activity.push({ id: message.id + ':reaction:' + user.id, channelId: message.channel.id, channelName: message.channel.name || 'channel', guildName: message.guild.name, author: user.username, content: 'Reacted ' + emoji + ' to a message', time: new Date().toLocaleString(), alert: false, eventType: 'reaction-add' });
    if (activity.length > 100) activity.shift();
  } catch (error) { console.warn('Could not process reaction add:', error.message); }
});
client.on(Events.MessageReactionRemove, async (reaction, user) => {
  try {
    if (user.bot) return;
    if (reaction.partial) await reaction.fetch();
    const message = reaction.message;
    if (!message.guild || !config.allowedGuildIds.includes(message.guild.id)) return;
    const emoji = reaction.emoji.id ? '<:' + reaction.emoji.name + ':' + reaction.emoji.id + '>' : reaction.emoji.name;
    activity.push({ id: message.id + ':reaction-remove:' + user.id, channelId: message.channel.id, channelName: message.channel.name || 'channel', guildName: message.guild.name, author: user.username, content: 'Removed reaction ' + emoji + ' from a message', time: new Date().toLocaleString(), alert: false, eventType: 'reaction-remove' });
    if (activity.length > 100) activity.shift();
  } catch (error) { console.warn('Could not process reaction removal:', error.message); }
});

// Keep a short local activity feed and alert the operator when Aster is addressed.
client.on(Events.MessageCreate, async (message) => {
  const isDirectMessage = !message.guild;
  const messageContext = {
    ready: client.isReady(), authorIsBot: message.author.bot, isDirectMessage,
    authorId: message.author.id, guildId: message.guild?.id || '',
    authorisedUserIds: config.authorisedUserIds, allowedGuildIds: config.allowedGuildIds
  };
  const initialDecision = classifyIncomingMessage(messageContext);
  if (!initialDecision.accepted) { eventEngine.filtered(initialDecision.reason); return; }

  let isReplyToAster = false;
  const referencedId = message.reference?.messageId;
  if (referencedId && message.channel?.messages) {
    const cached = replyTargetCache.get(referencedId);
    if (cached && cached.expiresAt > Date.now()) {
      isReplyToAster = cached.isAster;
    } else {
      try {
        const referenced = await message.channel.messages.fetch(referencedId);
        isReplyToAster = referenced.author.id === client.user.id;
        replyTargetCache.set(referencedId, { isAster: isReplyToAster, expiresAt: Date.now() + 60000 });
        if (replyTargetCache.size > 500) {
          const oldest = replyTargetCache.keys().next().value;
          replyTargetCache.delete(oldest);
        }
      } catch {
        // The referenced message may have been deleted or become inaccessible.
      }
    }
  }

  const isMention = message.mentions.users.has(client.user.id);
  const decision = classifyIncomingMessage({ ...messageContext, isMention, isReplyToAster });
  const alert = decision.alert;
  const author = message.member?.displayName || message.author.username;
  const channelName = isDirectMessage ? 'Direct message' : (message.channel?.name || 'channel');
  const fullContent = (message.content || '[no text content]').slice(0, 2000);
  const preview = fullContent.replace(/\s+/g, ' ').slice(0, 180);
  const reason = decision.reason;

  activity.push({
    id: message.id,
    channelId: message.channel.id,
    channelName,
    guildName: message.guild?.name || 'Direct message',
    author,
    content: fullContent,
    time: new Date(message.createdTimestamp).toLocaleString(),
    alert
  });
  if (activity.length > 100) activity.shift();

  if (!alert) { eventEngine.filtered(decision.reason); return; }

  console.log('');
  console.log('🔔 INCOMING MESSAGE FOR ASTER');
  console.log(author + ' in ' + (message.guild?.name || 'Direct message') + ' / ' + (isDirectMessage ? 'DM' : '#' + channelName) + ' (' + reason + ')');
  console.log('Message: ' + preview);
  console.log('Channel ID: ' + message.channel.id);
  console.log('Message ID: ' + message.id);
  if (!isDirectMessage) console.log('Reply from Termux: reply ' + message.channel.id + ' ' + message.id + ' <your message>');
  process.stdout.write('\x07');
  if (process.stdin.isTTY) process.stdout.write('Aster> ');

  eventEngine.publish({
    id: 'discord-message:' + message.id,
    dedupeKey: 'discord-message:' + message.id,
    source: 'discord',
    category: decision.category,
    severity: 'info',
    title: isDirectMessage ? 'New direct message' : isMention ? 'Aster was mentioned' : 'New reply to Aster',
    body: isDirectMessage ? author + ' sent Aster a direct message: ' + preview : author + ' in #' + channelName + ': ' + preview,
    author, guildName: message.guild?.name || 'Direct message', channelName,
    channelId: message.channel.id, messageId: message.id
  });
});

function startTerminalConsole() {
  if (!process.stdin.isTTY) return;

  const terminal = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: 'Aster> '
  });

  const help = () => {
    console.log([
      '',
      'Aster terminal commands:',
      '  help                         Show this help',
      '  status                       Show connection and provider status',
      '  dashboard                    Open the graphical dashboard in your browser',
      '  servers                      List servers Aster has joined',
      '  channels [server_id]         List channels (defaults to your only allowed server)',
      '  send <channel_id> <message>  Send a message to a server channel',
      '  reply <channel_id> <message_id> <text>  Reply to a specific message',
      '  quit                         Shut Aster down',
      '',
      'When an authorised user DMs Aster, mentions Aster, or replies to Aster, incoming alerts appear here.',
      '',
      'Tip: enable Developer Mode in Discord, then copy a channel ID.',
      'Messages can be sent only to servers in ALLOWED_GUILD_IDS.',
      ''
    ].join('\n'));
  };

  terminal.on('line', async (line) => {
    const input = line.trim();
    if (!input) {
      terminal.prompt();
      return;
    }

    const [command, ...args] = input.split(/\s+/);

    try {
      if (command === 'help') {
        help();
      } else if (command === 'dashboard' || command === 'ui') {
        dashboard.open();
      } else if (command === 'status') {
        console.log(client.isReady()
          ? `Connected as ${client.user.tag} | Gateway latency: ${client.ws.ping} ms | AI: ${config.aiProvider} (mock/no model calls)`
          : 'Not connected to Discord yet.');
      } else if (command === 'servers') {
        if (!client.isReady()) {
          console.log('Aster is not connected yet.');
        } else {
          const guilds = [...client.guilds.cache.values()];
          if (guilds.length === 0) console.log('Aster has not joined any servers.');
          for (const guild of guilds) {
            const allowed = config.allowedGuildIds.includes(guild.id);
            console.log(`${guild.name} | ID: ${guild.id} | ${allowed ? 'allowed' : 'not allowlisted'}`);
          }
        }
      } else if (command === 'channels' || command === 'c') {
        const guildId = args[0] || (config.allowedGuildIds.length === 1 ? config.allowedGuildIds[0] : null);
        if (!guildId) {
          console.log('Usage: channels <server_id> (or configure one allowed server)');
        } else if (!config.allowedGuildIds.includes(guildId)) {
          console.log('That server is not in ALLOWED_GUILD_IDS.');
        } else {
          const guild = await client.guilds.fetch(guildId);
          const channels = await guild.channels.fetch();
          const sendable = [...channels.values()].filter(
            (channel) => channel && channel.isTextBased() && channel.isSendable() && !channel.isThread() && channel.permissionsFor(client.user)?.has(PermissionFlagsBits.SendMessages)
          );
          for (const channel of sendable) {
            console.log(`#${channel.name} | ID: ${channel.id}`);
          }
          if (sendable.length === 0) console.log('No sendable text channels found.');
        }
      } else if (command === 'reply' || command === 'r') {
        const channelId = args.shift();
        const messageId = args.shift();
        const message = args.join(' ');
        if (!channelId || !messageId || !message) {
          console.log('Usage: reply <channel_id> <message_id> <text>');
        } else if (!client.isReady()) {
          console.log('Aster is not connected yet.');
        } else if (message.length > 2000) {
          console.log('Discord messages must be 2,000 characters or fewer.');
        } else {
          const sent = await discordService.sendMessage({
            channelId,
            content: message,
            replyToMessageId: messageId
          });
          console.log(`Replied to ${messageId}. New message: ${sent.id}`);
        }
      } else if (command === 'send') {
        const channelId = args.shift();
        const message = args.join(' ');
        if (!channelId || !message) {
          console.log('Usage: send <channel_id> <message>');
        } else if (!client.isReady()) {
          console.log('Aster is not connected yet.');
        } else if (message.length > 2000) {
          console.log('Discord messages must be 2,000 characters or fewer.');
        } else {
          const sent = await discordService.sendMessage({ channelId, content: message });
          console.log(`Sent message ${sent.id}.`);
        }
      } else if (command === 'quit' || command === 'exit') {
        terminal.close();
        process.kill(process.pid, 'SIGINT');
        return;
      } else {
        console.log(`Unknown command: ${command}. Type "help".`);
      }
    } catch (error) {
      console.error('Terminal command failed:', error.message);
    }

    terminal.prompt();
  });

  terminal.on('close', () => {
    // Closing the input interface alone does not stop the Discord bot.
  });

  console.log('Terminal control ready. Type "help" for commands.');
  terminal.prompt();
}

client.on(Events.Error, (error) => {
  console.error('Discord client error:', error);
  eventEngine.publish({ source: 'discord', category: 'error', severity: 'error', title: 'Discord client error', body: 'Aster encountered a Discord client error: ' + String(error?.message || 'Unknown error').slice(0, 220), dedupeKey: 'discord-client-error:' + String(error?.code || error?.message || 'unknown') });
});

client.on(Events.Warn, (warning) => {
  console.warn('Discord warning:', warning);
  eventEngine.publish({ source: 'discord', category: 'warning', severity: 'warning', title: 'Discord warning', body: String(warning).slice(0, 300), dedupeKey: 'discord-warning:' + String(warning).slice(0, 100) });
});

client.on(Events.ShardDisconnect, (closeEvent, shardId) => {
  const code = closeEvent?.code || 'unknown';
  console.warn('Discord Gateway disconnected. Shard:', shardId, 'Code:', code);
  eventEngine.publish({ source: 'gateway', category: 'connection', severity: 'warning', title: 'Discord disconnected', body: 'Aster lost its Discord Gateway connection (shard ' + shardId + ', code ' + code + '). Reconnection will be attempted automatically.', dedupeKey: 'gateway-disconnect:' + shardId + ':' + code });
});

client.on(Events.ShardReconnecting, (shardId) => {
  eventEngine.publish({ source: 'gateway', category: 'connection', severity: 'warning', title: 'Reconnecting to Discord', body: 'Aster is reconnecting to the Discord Gateway (shard ' + shardId + ').', dedupeKey: 'gateway-reconnecting:' + shardId });
});

client.on(Events.ShardResume, (shardId, replayedEvents) => {
  eventEngine.publish({ source: 'gateway', category: 'connection', severity: 'success', title: 'Discord connection restored', body: 'Aster reconnected to Discord (shard ' + shardId + '). Replayed events: ' + replayedEvents + '.', dedupeKey: 'gateway-resumed:' + shardId + ':' + Math.floor(Date.now() / 30000), notify: false });
});

client.on(Events.ShardError, (error, shardId) => {
  console.error('Discord shard error:', shardId, error);
  eventEngine.publish({ source: 'gateway', category: 'error', severity: 'error', title: 'Discord Gateway error', body: 'Aster encountered a Gateway error on shard ' + shardId + ': ' + String(error?.message || 'Unknown error').slice(0, 220), dedupeKey: 'gateway-error:' + shardId + ':' + String(error?.code || error?.message || 'unknown') });
});

process.on('unhandledRejection', (error) => {
  console.error('Unhandled promise rejection:', error);
  eventEngine.publish({ source: 'runtime', category: 'error', severity: 'error', title: 'Unhandled promise rejection', body: 'An internal Aster operation failed unexpectedly. Check the service logs for details.', dedupeKey: 'unhandled-rejection:' + String(error?.message || error).slice(0, 120) });
});

process.on('uncaughtExceptionMonitor', (error) => {
  eventEngine.publish({ source: 'runtime', category: 'error', severity: 'critical', title: 'Aster process exception', body: 'Aster encountered an uncaught exception and may be shutting down. Check the service logs immediately.', dedupeKey: 'uncaught-exception:' + String(error?.message || error).slice(0, 120) });
});

process.on('warning', (warning) => {
  eventEngine.publish({ source: 'runtime', category: 'warning', severity: 'warning', title: 'Node.js runtime warning', body: String(warning?.name || 'Warning') + ': ' + String(warning?.message || warning).slice(0, 240), dedupeKey: 'runtime-warning:' + String(warning?.code || warning?.message || 'unknown') });
});

let shuttingDown = false;
async function shutdownAster(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('Shutting down Aster (' + signal + ')...');
  dashboard.close();
  apiServer.close();
  client.destroy();
  process.exit(0);
}

process.on('SIGINT', () => { shutdownAster('SIGINT').catch(() => process.exit(1)); });
process.on('SIGTERM', () => { shutdownAster('SIGTERM').catch(() => process.exit(1)); });

const getAsterActivity = () => [...eventEngine.getActivity(), ...activity.filter(item => !item.alert)].slice(0, 100);
const dashboard = startDashboard({ client, config, discordService, eventEngine, getActivity: getAsterActivity });
let apiServer = { close() {} };
try {
  apiServer = startApiServer({ client, config, discordService, eventEngine, getActivity: getAsterActivity });
  apiServer.ready.catch((error) => {
    console.error('Aster local API could not start:', error.message);
    eventEngine.publish({ source: 'runtime', category: 'warning', severity: 'warning', title: 'Aster API unavailable', body: 'The local API could not bind to its configured loopback port. The Discord bot and dashboard remain available.', dedupeKey: 'api-start-failed' });
  });
} catch (error) {
  console.error('Aster local API could not initialise:', error.message);
  eventEngine.publish({ source: 'runtime', category: 'warning', severity: 'warning', title: 'Aster API unavailable', body: 'The local API could not initialise its private credentials or services. The Discord bot and dashboard remain available.', dedupeKey: 'api-init-failed' });
}

startTerminalConsole();
client.login(config.token).catch((error) => {
  console.error('Could not log in to Discord:', error.message);
  dashboard.close();
  apiServer.close();
  client.destroy();
  process.exit(1);
});
