'use strict';

const { SlashCommandBuilder } = require('discord.js');

const asterCommand = new SlashCommandBuilder()
  .setName('aster')
  .setDescription('Commands for Aster')
  .addSubcommand((subcommand) =>
    subcommand
      .setName('ping')
      .setDescription('Check whether Aster is connected'))
  .addSubcommand((subcommand) =>
    subcommand
      .setName('about')
      .setDescription('Show Aster current capabilities and status'));

module.exports = { asterCommand };
