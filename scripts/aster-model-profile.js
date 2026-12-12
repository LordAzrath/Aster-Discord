'use strict';

const path = require('node:path');
const { createModelProfileStore } = require('../src/services/model-profile-store');

const store = createModelProfileStore({ storagePath: path.join(__dirname, '..', 'data', 'model-profile.json') });

function main() {
  const current = store.get();
  const profile = current.profile;
  console.log(profile.name + ' · ' + profile.description);
  console.log('Architect 1 is the only available profile.');
  console.log('Billing: free-only OpenRouter inference.');
  for (const [roleId, role] of Object.entries(profile.roles)) {
    console.log('  ' + roleId + ': ' + role.model.label + ' [' + role.model.id + ']');
  }
  if (current.updatedAt) console.log('Selected: ' + current.updatedAt);
  return 0;
}

process.exitCode = main();
