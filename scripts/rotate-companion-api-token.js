'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
const credentialsPath = path.join(root, 'data', 'api-credentials.json');
const bootstrapPath = path.join(root, 'data', 'api-companion-bootstrap');

function writePrivate(filePath, value) {
  const temporary = filePath + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, value, { mode: 0o600, flag: 'wx' });
  fs.chmodSync(temporary, 0o600);
  fs.renameSync(temporary, filePath);
}

try {
  const credentials = JSON.parse(fs.readFileSync(credentialsPath, 'utf8'));
  if (!credentials?.mcp?.token || !credentials?.companion || !Array.isArray(credentials.companion.scopes)) {
    throw new Error('Aster API credential structure is invalid.');
  }
  const token = crypto.randomBytes(32).toString('hex');
  credentials.version = 2;
  credentials.companion.tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  delete credentials.companion.token;
  if (!credentials.companion.scopes.includes('review')) credentials.companion.scopes.push('review');
  writePrivate(credentialsPath, JSON.stringify(credentials, null, 2) + '\n');
  writePrivate(bootstrapPath, token + '\n');
  try { fs.chmodSync(path.dirname(credentialsPath), 0o700); } catch { /* Best effort. */ }
  process.stdout.write('Companion API credential rotated. Aster must restart before the new credential is accepted.\n');
} catch (error) {
  process.stderr.write(String(error?.message || 'Could not rotate Companion API credential.') + '\n');
  process.exitCode = 1;
}
