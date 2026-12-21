'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = process.env.ASTER_ROOT || path.join(process.env.HOME || '', 'Aster');
const mapPath = path.join(__dirname, 'aster-command-map.json');
const registry = JSON.parse(fs.readFileSync(mapPath, 'utf8'));

function normalize(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
}

const aliases = new Map();
for (const entry of registry.commands) {
  for (const alias of [entry.command, ...entry.synonyms, ...entry.orientations]) {
    const key = normalize(alias);
    const existing = aliases.get(key);
    if (existing && existing.command !== entry.command) {
      throw new Error('Ambiguous Aster command alias "' + alias + '" maps to both ' + existing.command + ' and ' + entry.command + '.');
    }
    aliases.set(key, { command: entry.command, phrase: alias });
  }
}

function resolve(tokens) {
  const max = Math.min(4, tokens.length);
  for (let count = max; count >= 1; count -= 1) {
    const key = normalize(tokens.slice(0, count).join(' '));
    const match = aliases.get(key);
    if (match) return { ...match, consumed: count, args: tokens.slice(count) };
  }
  return null;
}

function run(program, args = []) {
  const result = spawnSync(program, args, {
    cwd: ROOT,
    env: process.env,
    stdio: 'inherit'
  });
  if (result.error) {
    process.stderr.write('Could not run ' + program + ': ' + result.error.message + '\n');
    return 1;
  }
  return result.status === null ? 1 : result.status;
}

function runBash(script, args = []) {
  return run('bash', [path.join(ROOT, 'scripts', script), ...args]);
}

function help() {
  console.log('Use Aster <command> from any directory; a bare Aster enters ~/Aster.');
  console.log('Aster-prefixed Termux:Widget entries also enter the project before dispatch.');
  console.log('Aster commands:');
  for (const entry of registry.commands) {
    console.log('- ' + entry.command + ' — synonyms: ' + entry.synonyms.join(', '));
    if (entry.orientations.length) console.log('  word orders: ' + entry.orientations.join(' | '));
  }
  console.log('\nMultiword commands accept either word order where listed. Spaces, hyphens and underscores are interchangeable.');
}

function main() {
  const current = path.resolve(process.cwd());
  const expected = path.resolve(ROOT);
  if (current !== expected) {
    process.stderr.write('Aster commands only run from ' + expected + '. Enter that directory first.\n');
    return 2;
  }
  const tokens = process.argv.slice(2);
  if (tokens.length === 0) {
    help();
    return 0;
  }

  const match = resolve(tokens);
  if (!match) {
    process.stderr.write('Unknown Aster command: ' + tokens.join(' ') + '. Run Aster Help to see supported commands.\n');
    return 2;
  }

  if (process.env.ASTER_COMMAND_RESOLVE_ONLY === '1') {
    process.stdout.write(JSON.stringify({
      command: match.command,
      matchedPhrase: match.phrase,
      consumed: match.consumed,
      args: match.args
    }) + '\n');
    return 0;
  }

  const args = match.args;
  switch (match.command) {
    case 'open':
      console.log('Aster project directory: ' + ROOT);
      return 0;
    case 'backup':
      return runBash('backup-aster.sh', args);
    case 'update':
      return runBash('update-aster.sh', args);
    case 'update-app':
      return runBash('update-aster-app.sh', args);
    case 'run':
      return runBash('run-aster.sh', args);
    case 'start':
    case 'stop':
    case 'restart':
    case 'status':
    case 'logs':
    case 'dashboard': {
      const operation = match.command === 'dashboard' ? 'dashboard' : match.command;
      return runBash('aster-service.sh', [operation, ...args]);
    }
    case 'diagnose':
      return runBash('aster-doctor.sh', args);
    case 'health-checkup':
      return runBash('aster-health.sh', args);
    case 'check': {
      const tests = run('npm', ['test']);
      if (tests !== 0) return tests;
      return run('npm', ['run', 'check']);
    }
    case 'maintenance':
      return runBash('aster-maintenance.sh', args);
    case 'publicity':
      return runBash('aster-publicity.sh', args);
    case 'shortcuts':
      return runBash('install-termux-shortcuts.sh', args);
    case 'app-setup':
      return runBash('setup-android-signing.sh', args);
    case 'companion-setup':
      return runBash('configure-termux-companion.sh', args);
    case 'boot-setup':
      return runBash('setup-termux-boot.sh', args);
    case 'notifications-test':
      return runBash('test-native-notifications.sh', args);
    case 'notifications-setup':
      console.log('Open Aster Companion App → Connect alerts. Grant Android notification permission if prompted.');
      return 0;
    case 'muse':
    case 'muse-status':
    case 'muse-setup':
    case 'muse-test':
    case 'muse-on':
    case 'muse-off':
    case 'muse-pause':
    case 'muse-resume':
    case 'muse-revoke': {
      if (args.length) {
        const subcommands = ['status', 'setup', 'on', 'off', 'pair', 'pause', 'resume', 'test', 'serve', 'revoke'];
        const typed = String(args[0]).toLowerCase();
        const suggestion = subcommands.find(name => name[0] === typed[0] && Math.abs(name.length - typed.length) <= 1);
        process.stderr.write('Unknown Aster Muse command: ' + args.join(' ') + (suggestion ? '. Did you mean "Aster Muse ' + suggestion[0].toUpperCase() + suggestion.slice(1) + '"?' : '') + '\n');
        process.stderr.write('Aster Muse commands: Status, Setup, On, Off, Pair [serverId], Pause, Resume, Test, Serve [On|Status|Off], Revoke.\n');
        return 2;
      }
      const subcommand = match.command === 'muse' ? 'status' : match.command.slice('muse-'.length);
      const result = run('node', [path.join(ROOT, 'scripts', 'aster-muse.js'), subcommand]);
      return match.command === 'muse-on' && result === 0 ? runBash('aster-service.sh', ['restart']) : result;
    }
    case 'muse-pair':
      return run('node', [path.join(ROOT, 'scripts', 'aster-muse.js'), 'pair', ...args]);
    case 'muse-serve':
      return run('node', [path.join(ROOT, 'scripts', 'aster-muse.js'), 'serve', ...args]);
    case 'model':
      return run('node', [path.join(ROOT, 'scripts', 'aster-model-profile.js'), 'show']);
    case 'memory-verify':
      return run('node', [path.join(ROOT, 'scripts', 'aster-memory.js'), 'verify', ...args]);
    case 'memory-optimize':
      return run('node', [path.join(ROOT, 'scripts', 'aster-memory.js'), 'optimize', ...args]);
    case 'memory-record-history':
      return run('node', [path.join(ROOT, 'scripts', 'aster-memory.js'), 'history', ...args]);
    case 'memory-status':
      return run('node', [path.join(ROOT, 'scripts', 'aster-memory.js'), 'status', ...args]);
    case 'memory-reindex':
      return run('node', [path.join(ROOT, 'scripts', 'aster-memory.js'), 'reindex', ...args]);
    case 'memory-search':
      return run('node', [path.join(ROOT, 'scripts', 'aster-memory.js'), 'search', ...args]);
    case 'memory-events':
      return run('node', [path.join(ROOT, 'scripts', 'aster-memory.js'), 'events', ...args]);
    case 'memory-messages':
      return run('node', [path.join(ROOT, 'scripts', 'aster-memory.js'), 'messages', ...args]);
    case 'memory-snapshot':
      return run('node', [path.join(ROOT, 'scripts', 'aster-memory.js'), 'snapshot', ...args]);
    case 'help':
      help();
      return 0;
    default:
      process.stderr.write('Command registry entry has no handler: ' + match.command + '\n');
      return 2;
  }
}

if (require.main === module) process.exitCode = main();

module.exports = { resolve, registry };
