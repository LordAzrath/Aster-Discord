'use strict';

const path = require('node:path');
const { createModelProfileStore } = require('../src/services/model-profile-store');

const store = createModelProfileStore({ storagePath: path.join(__dirname, '..', 'data', 'model-profile.json') });

function describe() {
  const current = store.get();
  const profile = current.profile;
  console.log(profile.name + ' · ' + profile.description);
  console.log('Billing: ' + (profile.pricingTier === 'paid' ? 'PAID OpenRouter inference; no paid fallback outside this selected profile.' : 'Free-only OpenRouter inference.'));
  if (profile.pricingTier === 'paid') {
    console.log('Hard spend limits: $' + profile.costPolicy.dailyBudgetUsd.toFixed(2) + '/day · $' + profile.costPolicy.monthlyBudgetUsd.toFixed(2) + '/month · $' + profile.costPolicy.maxRequestUsd.toFixed(2) + '/request.');
  }
  for (const [roleId, role] of Object.entries(profile.roles)) {
    const model = role.model;
    const price = model.pricingTier === 'free' ? 'free' : 'max $' + model.inputUsdPerMillion + ' input / max $' + model.outputUsdPerMillion + ' output per 1M tokens';
    console.log('  ' + roleId + ': ' + model.label + ' [' + model.id + '] · ' + price);
  }
  if (current.updatedAt) console.log('Selected: ' + current.updatedAt);
  if (profile.pricingTier === 'paid') console.log('The paid profile is only used after this explicit selection. It never silently falls back to Architect 1 or another paid model.');
}

function main() {
  const command = String(process.argv[2] || 'show').toLowerCase();
  if (command === 'show' || command === 'status' || command === 'model') {
    describe();
    return 0;
  }
  if (command === 'switch') {
    const current = store.get();
    const next = current.profileId === 'architect1' ? 'architect2' : 'architect1';
    const saved = store.set(next);
    console.log('Model profile changed: ' + saved.profile.name + '.');
    console.log('Aster will apply it after the service restarts.');
    describe();
    return 0;
  }
  process.stderr.write('Usage: node scripts/aster-model-profile.js [show|switch]\n');
  return 2;
}

process.exitCode = main();
 + model.inputUsdPerMillion + ' input / max ;
    console.log('  ' + roleId + ': ' + model.label + ' [' + model.id + '] · ' + price);
  }
  if (current.updatedAt) console.log('Selected: ' + current.updatedAt);
  if (profile.pricingTier === 'paid') console.log('The paid profile is only used after this explicit selection. It never silently falls back to Architect 1 or another paid model.');
}

function main() {
  const command = String(process.argv[2] || 'show').toLowerCase();
  if (command === 'show' || command === 'status' || command === 'model') {
    describe();
    return 0;
  }
  if (command === 'switch') {
    const current = store.get();
    const next = current.profileId === 'architect1' ? 'architect2' : 'architect1';
    const saved = store.set(next);
    console.log('Model profile changed: ' + saved.profile.name + '.');
    console.log('Aster will apply it after the service restarts.');
    describe();
    return 0;
  }
  process.stderr.write('Usage: node scripts/aster-model-profile.js [show|switch]\n');
  return 2;
}

process.exitCode = main();
 + model.outputUsdPerMillion + ' output per 1M tokens';
    console.log('  ' + roleId + ': ' + model.label + ' [' + model.id + '] · ' + price);
  }
  if (current.updatedAt) console.log('Selected: ' + current.updatedAt);
  if (profile.pricingTier === 'paid') console.log('The paid profile is only used after this explicit selection. It never silently falls back to Architect 1 or another paid model.');
}

function main() {
  const command = String(process.argv[2] || 'show').toLowerCase();
  if (command === 'show' || command === 'status' || command === 'model') {
    describe();
    return 0;
  }
  if (command === 'switch') {
    const current = store.get();
    const next = current.profileId === 'architect1' ? 'architect2' : 'architect1';
    const saved = store.set(next);
    console.log('Model profile changed: ' + saved.profile.name + '.');
    console.log('Aster will apply it after the service restarts.');
    describe();
    return 0;
  }
  process.stderr.write('Usage: node scripts/aster-model-profile.js [show|switch]\n');
  return 2;
}

process.exitCode = main();
