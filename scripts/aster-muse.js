'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createMuseBridge } = require('../src/services/muse-bridge');
const { ensureApiCredentials } = require('../src/services/api-credentials');
const { listMuseTools } = require('../src/services/muse-mcp-tools');
const { diagnoseTransport, serveOn, serveOff, findTailscaleBinaries } = require('../src/services/muse-diagnostics');

const ROOT = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(ROOT, '.env') });
const dataDir = process.env.ASTER_DATA_DIR ? path.resolve(process.env.ASTER_DATA_DIR) : path.join(ROOT, 'data');
const credentialsPath = path.join(dataDir, 'api-credentials.json');
const legacyBootstrapPath = path.join(dataDir, 'api-muse-bootstrap');
const endpoint = 'http://127.0.0.1:' + (process.env.ASTER_MUSE_MCP_PORT || '8790') + '/mcp';

function readCredentials() {
  // Self-heal: ensureApiCredentials migrates pre-1.3.6.4 credential files
  // (no muse entry), retires legacy plaintext Muse tokens and creates the
  // file on a fresh install. The muse entry is only the master enable
  // switch; the real credential is issued by pairing into muse-bridge.json.
  // A corrupt/invalid file is reported, never overwritten.
  try { return ensureApiCredentials(credentialsPath); }
  catch (error) {
    throw new Error('data/api-credentials.json is invalid (' + String(error?.message || error).slice(0, 160) + '). It was left untouched; restore it from the updater backup, then run Aster Muse Status.');
  }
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
  console.log('2. Expose only port 8790 through Tailscale Serve HTTPS (tailnet only, never Funnel):');
  console.log('     Muse Serve On        (or: tailscale serve --bg --https=443 http://127.0.0.1:8790)');
  console.log('   Set ASTER_MUSE_MCP_ALLOWED_HOSTS to your exact <device>.<tailnet>.ts.net hostname.');
  console.log('   Diagnose the whole chain any time with Muse Test or Muse Serve Status.');
  console.log('3. Generate a one-time pairing code: Aster Muse Pair [serverId]');
  console.log('   (or dashboard → Muse bridge panel). Codes expire after 5 minutes; regenerating invalidates the old code.');
  console.log('4. Enter the code in Muse when it asks for the Aster credential.');
  console.log('Muse then has ' + listMuseTools().length + ' tools: full normal-AI parity (Memory/Historian and Code included) plus deliveries, tasks, identity, visibility, agent status, action preview, full tool registry, bridge status, agent chat and AutoMod rule listing, locked to the paired server.');
  console.log('Pause writes: Aster Muse Pause · Resume: Aster Muse Resume · Kill switch/revoke: Aster Muse Revoke');
}

function pair(guildIdArg) {
  const value = readCredentials();
  if (!value.muse.enabled) {
    console.log('Warning: the Muse gateway is disabled. This code expires in 5 minutes and can only be redeemed after Aster Muse On (which restarts Aster).');
  }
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
  const diagnostics = bridgeStatus.authDiagnostics || {};
  console.log('Last auth failure: ' + (diagnostics.lastFailureAt
    ? diagnostics.lastFailureReason + ' at ' + diagnostics.lastFailureAt + ' (' + (diagnostics.failureCount || 0) + ' total; codes/tokens are never recorded)'
    : 'none recorded'));
  if (diagnostics.pairingAttemptsRemaining !== null && diagnostics.pairingAttemptsRemaining !== undefined) {
    console.log('Pairing attempts remaining: ' + diagnostics.pairingAttemptsRemaining);
  }
  const allowedHosts = String(process.env.ASTER_MUSE_MCP_ALLOWED_HOSTS || '').split(',').map((value) => value.trim()).filter(Boolean);
  console.log('Allowed hosts: ' + (allowedHosts.length ? allowedHosts.join(', ') : 'none set — remote requests will get 403; set ASTER_MUSE_MCP_ALLOWED_HOSTS in .env'));
  const binaries = findTailscaleBinaries({ dataDir });
  console.log('Tailscale CLI: ' + (binaries.tailscale || 'not found — Muse Serve Status explains next steps'));
  const state = bridgeStatus.paired
    ? (bridgeStatus.pausedAll ? 'paired (all access paused)' : bridgeStatus.pausedWrites ? 'paired (writes paused)' : 'paired')
    : bridgeStatus.pairingActive ? 'pairing pending' : bridgeStatus.revokedAt ? 'revoked — Aster Muse On, then Aster Muse Pair to pair again' : 'not set up — Aster Muse On, then Aster Muse Pair';
  console.log('State: ' + state);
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
  const value = readCredentials();
  bridge().revoke();
  value.muse.enabled = false;
  // Retire any legacy bootstrap token so it can never authenticate again.
  value.muse.tokenHash = crypto.createHash('sha256').update(crypto.randomBytes(32)).digest('hex');
  saveCredentials(value);
  try { fs.rmSync(legacyBootstrapPath, { force: true }); } catch {}
  console.log('Muse credential revoked and integration disabled. The previous credential is no longer accepted.');
  console.log('Run Aster Muse On, then Aster Muse Pair to pair again.');
}

async function gatewayHealth() {
  try {
    const response = await fetch('http://127.0.0.1:' + (process.env.ASTER_MUSE_MCP_PORT || '8790') + '/health', { signal: AbortSignal.timeout(3000) });
    if (!response.ok) return { reachable: false, enabled: false, paired: false };
    const value = await response.json();
    return { reachable: true, enabled: value.enabled === true, paired: value.paired === true, guildId: value.guildId || null, transport: value.transport, bind: value.bind, port: value.port };
  } catch {
    return { reachable: false, enabled: false, paired: false };
  }
}

function printChecks(checks) {
  for (const check of checks) {
    console.log((check.ok ? '  OK  ' : '  !!  ') + check.label + ' — ' + check.detail);
    if (!check.ok && check.next) console.log('        Next: ' + check.next);
  }
}

async function test() {
  const value = readCredentials();
  const health = await gatewayHealth();
  const bridgeStatus = bridge().status();
  console.log('Muse gateway: ' + (value.muse.enabled ? 'enabled' : 'disabled'));
  console.log('Transport: Streamable HTTP');
  console.log('Bind: 127.0.0.1:' + (process.env.ASTER_MUSE_MCP_PORT || '8790'));
  console.log('Paired: ' + (bridgeStatus.paired ? 'yes, server ' + bridgeStatus.guildId : 'no'));
  const diagnostics = bridgeStatus.authDiagnostics || {};
  if (diagnostics.lastFailureAt) {
    console.log('Last auth failure: ' + diagnostics.lastFailureReason + ' at ' + diagnostics.lastFailureAt
      + ' — see docs/MUSE-BRIDGE.md troubleshooting for what each reason means.');
  }
  console.log('Transport chain:');
  const allowedHosts = String(process.env.ASTER_MUSE_MCP_ALLOWED_HOSTS || '').split(',').map((entry) => entry.trim()).filter(Boolean);
  const report = diagnoseTransport({
    gateway: { enabled: value.muse.enabled, reachable: health.reachable, paired: bridgeStatus.paired, port: process.env.ASTER_MUSE_MCP_PORT || '8790' },
    allowedHosts,
    dataDir
  });
  printChecks(report.checks);
  if (!health.reachable) {
    process.exitCode = 1;
  }
}

async function serve(action) {
  const verb = String(action || 'status').toLowerCase();
  if (verb === 'on') {
    const result = await serveOn({ dataDir });
    for (const line of result.lines) console.log(line);
    if (!result.ok) process.exitCode = 1;
    return;
  }
  if (verb === 'off') {
    const result = serveOff({ dataDir });
    for (const line of result.lines) console.log(line);
    if (!result.ok) process.exitCode = 1;
    return;
  }
  if (verb !== 'status') {
    process.stderr.write('Usage: Muse Serve [On|Status|Off] — tailnet-only Serve to 127.0.0.1:8790.\n');
    process.exitCode = 2;
    return;
  }
  const value = readCredentials();
  const health = await gatewayHealth();
  const bridgeStatus = bridge().status();
  const allowedHosts = String(process.env.ASTER_MUSE_MCP_ALLOWED_HOSTS || '').split(',').map((entry) => entry.trim()).filter(Boolean);
  console.log('Muse Serve status (tailnet-only HTTPS to 127.0.0.1:8790; never Funnel, never 8787/8788):');
  const report = diagnoseTransport({
    gateway: { enabled: value.muse.enabled, reachable: health.reachable, paired: bridgeStatus.paired, port: process.env.ASTER_MUSE_MCP_PORT || '8790' },
    allowedHosts,
    dataDir
  });
  printChecks(report.checks);
  if (report.daemon.dnsName) console.log('Muse endpoint: https://' + report.daemon.dnsName + '/mcp');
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
  if (command === 'serve') return serve(process.argv[3]);
  const commands = ['status', 'setup', 'on', 'off', 'pair', 'pause', 'resume', 'test', 'serve', 'revoke'];
  const suggestion = commands.find(name => name.startsWith(command.slice(0, 1)) && Math.abs(name.length - command.length) <= 1) || null;
  process.stderr.write('Unknown Aster Muse command: ' + command + (suggestion ? '. Did you mean "' + suggestion + '"?' : '') + '\n');
  process.stderr.write('Aster Muse commands: status, setup, on, off, pair [serverId], pause, resume, test, serve [on|status|off], revoke\n');
  process.exitCode = 2;
  return 2;
}

main().catch(error => {
  process.stderr.write('Aster Muse: ' + String(error?.message || error).slice(0, 300) + '\n');
  process.exitCode = 1;
});
