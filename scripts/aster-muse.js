'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createMuseBridge } = require('../src/services/muse-bridge');

const ROOT = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(ROOT, '.env') });
const dataDir = path.join(ROOT, 'data');
const credentialsPath = path.join(dataDir, 'api-credentials.json');
const legacyBootstrapPath = path.join(dataDir, 'api-muse-bootstrap');
const endpoint = 'http://127.0.0.1:' + (process.env.ASTER_MUSE_MCP_PORT || '8790') + '/mcp';

function readCredentials() {
  let value;
  try { value = JSON.parse(fs.readFileSync(credentialsPath, 'utf8')); }
  catch { throw new Error('Start Aster once to initialise API credentials before configuring Muse.'); }
  if (!value.muse || !Array.isArray(value.muse.scopes)) {
    throw new Error('Muse credentials are missing or invalid. Run Aster Update, then try again.');
  }
  return value;
}

function writePrivate(filePath, value) {
  const temporary = filePath + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, value, { mode: 0o600, flag: 'wx' });
  try { fs.chmodSync(temporary, 0o600); } catch {}
  fs.renameSync(temporary, filePath);
}

function saveCredentials(value) {
  writePrivate(credentialsPath, JSON.stringify(value, null, 2) + '\n');
}

function bridge() {
  return createMuseBridge({ storagePath: path.join(dataDir, 'muse-bridge.json') });
}

function setup() {
  const value = readCredentials();
  const status = bridge().status();
  console.log('Aster Muse connection setup');
  console.log('Local MCP endpoint: ' + endpoint + ' (loopback only; never expose port 8788)');
  console.log('Gateway: ' + (value.muse.enabled ? 'ENABLED' : 'DISABLED — run Aster Muse On'));
  console.log('Paired: ' + (status.paired ? 'yes, server ' + status.guildId : 'no'));
  console.log('');
  console.log('1. Run Aster Muse On (enables the gateway and restarts Aster).');
  console.log('2. Expose only port 8790 through Tailscale Serve HTTPS:');
  console.log('     tailscale serve --bg --https=443 http://127.0.0.1:8790');
  console.log('   Set ASTER_MUSE_MCP_ALLOWED_HOSTS to your exact <device>.<tailnet>.ts.net hostname.');
  console.log('3. Generate a one-time pairing code: Aster Muse Pair [serverId]');
  console.log('   (or dashboard → Muse bridge panel). Codes expire after 5 minutes; regenerating invalidates the old code.');
  console.log('4. Enter the code in Muse when it asks for the Aster credential.');
  console.log('Muse then has the same tools as Aster\'s normal AI, locked to the paired server.');
  console.log('Pause writes: Aster Muse Pause · Resume: Aster Muse Resume · Kill switch/revoke: Aster Muse Revoke');
}

function pair(guildIdArg) {
  const store = bridge();
  const guildId = String(guildIdArg || store.status().guildId || process.env.DISCORD_GUILD_ID || '');
  if (!/^\d{17,20}$/.test(guildId)) {
    throw new Error('Usage: Aster Muse Pair <serverId> — the Discord server ID to lock Muse to (or generate the code in the dashboard Muse bridge panel).');
  }
  const pairing = store.startPairing({ guildId });
  console.log('Muse pairing code (one-time, expires in 5 minutes):');
  console.log('  ' + pairing.code);
  console.log('Server: ' + pairing.guildId);
  console.log('Enter this code in Muse now. Regenerating invalidates it. Do not share it elsewhere.');
}

function status() {
  const value = readCredentials();
  const bridgeStatus = bridge().status();
  console.log('Muse integration: ' + (value.muse.enabled ? 'ENABLED' : 'DISABLED'));
  console.log('Transport: Streamable HTTP');
  console.log('Local endpoint: ' + endpoint);
  console.log('Paired: ' + (bridgeStatus.paired ? 'yes (' + (bridgeStatus.clientName || 'Muse') + ')' : 'no'));
  console.log('Paired server: ' + (bridgeStatus.guildId || 'none'));
  console.log('Pairing code active: ' + (bridgeStatus.pairingActive ? 'yes, until ' + bridgeStatus.pairingExpiresAt : 'no'));
  console.log('Writes: ' + (bridgeStatus.pausedWrites ? 'PAUSED' : 'allowed'));
  console.log('All access: ' + (bridgeStatus.pausedAll ? 'PAUSED (kill switch)' : 'allowed'));
  console.log('Last used: ' + (bridgeStatus.lastUsedAt || 'never'));
}

function setEnabled(enabled) {
  const value = readCredentials();
  value.muse.enabled = enabled;
  saveCredentials(value);
  console.log('Muse integration ' + (enabled ? 'enabled' : 'disabled') + '.');
  if (enabled) console.log('Restart Aster to start the gateway, then Aster Muse Pair to generate a pairing code.');
  else console.log('New MCP requests are rejected immediately. Restart Aster later to stop the local listener entirely.');
}

function pause() {
  bridge().setPaused({ writes: true });
  console.log('Muse write access paused. Reads still work. Resume with Aster Muse Resume.');
}

function resume() {
  bridge().setPaused({ writes: false, all: false });
  console.log('Muse access resumed.');
}

function revoke() {
  bridge().revoke();
  const value = readCredentials();
  value.muse.enabled = false;
  // Retire any legacy bootstrap token so it can never authenticate again.
  value.muse.tokenHash = crypto.createHash('sha256').update(crypto.randomBytes(32)).digest('hex');
  saveCredentials(value);
  try { fs.rmSync(legacyBootstrapPath, { force: true }); } catch {}
  console.log('Muse credential revoked and integration disabled. The previous credential is no longer accepted.');
  console.log('Run Aster Muse On, then Aster Muse Pair to pair again.');
}

async function test() {
  const response = await fetch('http://127.0.0.1:' + (process.env.ASTER_MUSE_MCP_PORT || '8790') + '/health', { signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error('Muse gateway health check returned HTTP ' + response.status + '.');
  const value = await response.json();
  console.log('Muse gateway: ' + (value.enabled ? 'enabled' : 'disabled'));
  console.log('Transport: ' + value.transport);
  console.log('Bind: ' + value.bind + ':' + value.port);
  console.log('Paired: ' + (value.paired ? 'yes, server ' + value.guildId : 'no'));
}

async function main() {
  const command = String(process.argv[2] || 'status').toLowerCase();
  if (command === 'setup') return setup();
  if (command === 'pair') return pair(process.argv[3]);
  if (command === 'status') return status();
  if (command === 'on' || command === 'enable') return setEnabled(true);
  if (command === 'off' || command === 'disable') return setEnabled(false);
  if (command === 'pause') return pause();
  if (command === 'resume') return resume();
  if (command === 'revoke') return revoke();
  if (command === 'test') return test();
  console.log('Aster Muse commands: setup, pair [serverId], on, off, pause, resume, status, test, revoke');
  return 0;
}

main().catch(error => {
  process.stderr.write('Aster Muse: ' + String(error?.message || error).slice(0, 300) + '\n');
  process.exitCode = 1;
});
