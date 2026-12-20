'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(ROOT, '.env') });
const dataDir = path.join(ROOT, 'data');
const credentialsPath = path.join(dataDir, 'api-credentials.json');
const bootstrapPath = path.join(dataDir, 'api-muse-bootstrap');
const endpoint = 'http://127.0.0.1:' + (process.env.ASTER_MUSE_MCP_PORT || '8790') + '/mcp';

function readCredentials() {
  let value;
  try { value = JSON.parse(fs.readFileSync(credentialsPath, 'utf8')); }
  catch { throw new Error('Start Aster once to initialise API credentials before configuring Muse.'); }
  if (!value.muse || !/^[a-f0-9]{64}$/.test(value.muse.tokenHash || '') || !Array.isArray(value.muse.scopes)) {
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

function token() {
  let value = '';
  try { value = fs.readFileSync(bootstrapPath, 'utf8').trim(); } catch {}
  if (!/^[a-f0-9]{64}$/.test(value)) throw new Error('Muse setup token is unavailable. Run Aster once, then Aster Muse Setup.');
  if (crypto.createHash('sha256').update(value).digest('hex') !== readCredentials().muse.tokenHash) {
    throw new Error('Muse setup token does not match the active credential. Run Aster Muse Revoke to rotate it.');
  }
  return value;
}

function setup() {
  const secret = token();
  console.log('Aster Muse connection setup');
  console.log('Local MCP endpoint: ' + endpoint);
  console.log('Bearer token: ' + secret);
  console.log('');
  console.log('The endpoint is loopback-only. A cloud Muse connector needs a publicly reachable HTTPS tunnel to this exact local endpoint.');
  console.log('Keep the bearer token private. Do not paste it into public chats, issue trackers or logs.');
  console.log('Muse remains disabled until you run Aster Muse On.');
}

function status() {
  const value = readCredentials();
  console.log('Muse integration: ' + (value.muse.enabled ? 'ENABLED' : 'DISABLED'));
  console.log('Transport: Streamable HTTP');
  console.log('Local endpoint: ' + endpoint);
  console.log('Scopes: ' + value.muse.scopes.join(', '));
  console.log('Credential: ' + (fs.existsSync(bootstrapPath) ? 'provisioned' : 'missing'));
}

function setEnabled(enabled) {
  const value = readCredentials();
  value.muse.enabled = enabled;
  saveCredentials(value);
  console.log('Muse integration ' + (enabled ? 'enabled' : 'disabled') + '.');
  if (enabled) console.log('Restart Aster to start the gateway. Then expose only this endpoint through an HTTPS tunnel.');
  else console.log('New MCP requests are rejected immediately. Restart Aster later to stop the local listener entirely.');
}

function revoke() {
  const value = readCredentials();
  const next = crypto.randomBytes(32).toString('hex');
  value.muse.tokenHash = crypto.createHash('sha256').update(next).digest('hex');
  value.muse.enabled = false;
  writePrivate(bootstrapPath, next + '\n');
  saveCredentials(value);
  console.log('Muse credential rotated and integration disabled. The previous token is no longer accepted by the gateway.');
  console.log('Run Aster Muse Setup to retrieve the new token, then Aster Muse On when ready.');
}

async function test() {
  const response = await fetch('http://127.0.0.1:' + (process.env.ASTER_MUSE_MCP_PORT || '8790') + '/health', { signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error('Muse gateway health check returned HTTP ' + response.status + '.');
  const value = await response.json();
  console.log('Muse gateway: ' + (value.enabled ? 'enabled' : 'disabled'));
  console.log('Transport: ' + value.transport);
  console.log('Bind: ' + value.bind + ':' + value.port);
}

async function main() {
  const command = String(process.argv[2] || 'status').toLowerCase();
  if (command === 'setup') return setup();
  if (command === 'status') return status();
  if (command === 'on' || command === 'enable') return setEnabled(true);
  if (command === 'off' || command === 'disable') return setEnabled(false);
  if (command === 'revoke') return revoke();
  if (command === 'test') return test();
  console.log('Aster Muse commands: setup, on, off, status, test, revoke');
  return 0;
}

main().catch(error => {
  process.stderr.write('Aster Muse: ' + String(error?.message || error).slice(0, 300) + '\n');
  process.exitCode = 1;
});
