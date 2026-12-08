'use strict';

const fs = require('node:fs');
const path = require('node:path');

const file = path.join(__dirname, '..', 'data', 'api-companion-bootstrap');
try {
  const token = fs.readFileSync(file, 'utf8').trim();
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error();
  // This bootstrap secret is deliberately one-time: after Companion receives it,
  // the API keeps only its SHA-256 digest and the Android app keeps the secret
  // encrypted with Android Keystore.
  fs.unlinkSync(file);
  process.stdout.write(token + '\n');
} catch {
  process.stderr.write('No one-time Companion API credential is waiting. If this app has no saved API credential, run node scripts/rotate-companion-api-token.js, restart Aster, then tap Connect API.\n');
  process.exitCode = 1;
}
