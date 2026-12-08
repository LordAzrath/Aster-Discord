'use strict';

const fs = require('node:fs');
const path = require('node:path');

const file = path.join(__dirname, '..', 'data', 'api-credentials.json');
try {
  const credentials = JSON.parse(fs.readFileSync(file, 'utf8'));
  const token = credentials?.rest?.token;
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new Error();
  process.stdout.write(token + '\n');
} catch {
  process.stderr.write('The local REST API credential is unavailable. Start Aster once to initialise credentials.\n');
  process.exitCode = 1;
}
