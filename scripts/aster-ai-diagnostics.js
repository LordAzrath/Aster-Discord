'use strict';

const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

const envPath = process.argv[2] || path.join(__dirname, '..', '.env');
if (!fs.existsSync(envPath)) {
  console.log('AI configuration: local .env is missing; AI remains unavailable.');
  process.exit(0);
}

let values;
try {
  values = dotenv.parse(fs.readFileSync(envPath));
} catch {
  console.log('AI configuration: could not parse local .env; secret values were not displayed.');
  process.exit(0);
}

const provider = String(values.AI_PROVIDER || 'mock').trim().toLowerCase();
const keyConfigured = Boolean(String(values.OPENROUTER_API_KEY || '').trim());
const externalConsent = String(values.AI_EXTERNAL_PROCESSING_ENABLED || '').trim().toLowerCase() === 'true';
const aiEnabled = String(values.AI_ENABLED || '').trim().toLowerCase() === 'true';

console.log('AI configuration (secret values hidden):');
console.log('  Provider: ' + provider);
console.log('  OpenRouter API key: ' + (keyConfigured ? 'present' : 'missing'));
console.log('  AI_ENABLED: ' + aiEnabled);
console.log('  AI_EXTERNAL_PROCESSING_ENABLED: ' + externalConsent);

const issues = [];
if (provider !== 'openrouter') issues.push('Set AI_PROVIDER=openrouter.');
if (!keyConfigured) issues.push('Add OPENROUTER_API_KEY to the local .env file.');
if (!externalConsent) issues.push('Set AI_EXTERNAL_PROCESSING_ENABLED=true only if you consent to sending chat context to OpenRouter.');
if (!aiEnabled) issues.push('Set AI_ENABLED=true to activate model calls after provider setup.');
if (issues.length) {
  console.log('  AI setup needs attention:');
  for (const issue of issues) console.log('   - ' + issue);
} else {
  console.log('  AI setup flags are present. This does not test provider connectivity or guarantee free-model availability.');
}
