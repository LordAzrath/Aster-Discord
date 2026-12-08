'use strict';

const fs = require('node:fs');
const path = require('node:path');

const file = path.join(__dirname, '..', 'data', 'api-credentials.json');
try {
  const credentials = JSON.parse(fs.readFileSync(file, 'utf8'));
  const token = credentials?.companion?.token;
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new Error();
  process.stdout.write(token + '\n');
} catch {
  process.stderr.write('Aster API credentials are not initialised. Start Aster once, then reconnect API in Companion.\n');
  process.exitCode = 1;
}
