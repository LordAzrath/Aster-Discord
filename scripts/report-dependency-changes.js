'use strict';

// Report dependency changes between two package-lock.json files so update
// scripts can tell the user exactly what `npm ci` is about to change.
// Usage: node scripts/report-dependency-changes.js <old-lockfile> [new-lockfile]

const fs = require('node:fs');
const path = require('node:path');

function dependencyMap(lock) {
  const map = new Map();
  for (const [location, entry] of Object.entries(lock?.packages || {})) {
    if (!location || !entry?.version) continue;
    map.set(location.split('node_modules/').pop(), entry.version);
  }
  return map;
}

function diffDependencies(oldLock, newLock) {
  const before = dependencyMap(oldLock);
  const after = dependencyMap(newLock);
  const changes = [];
  for (const [name, version] of after) {
    if (!before.has(name)) changes.push(`added ${name}@${version}`);
    else if (before.get(name) !== version) changes.push(`updated ${name} ${before.get(name)} -> ${version}`);
  }
  for (const [name, version] of before) {
    if (!after.has(name)) changes.push(`removed ${name}@${version}`);
  }
  return changes.sort();
}

if (require.main === module) {
  const oldPath = process.argv[2];
  const newPath = process.argv[3] || path.join(__dirname, '..', 'package-lock.json');
  let oldLock = null;
  try { oldLock = JSON.parse(fs.readFileSync(oldPath, 'utf8')); } catch { /* first install */ }
  const newLock = JSON.parse(fs.readFileSync(newPath, 'utf8'));
  const changes = diffDependencies(oldLock, newLock);
  if (!changes.length) process.stdout.write('No dependency changes.\n');
  else {
    process.stdout.write(`Dependency changes (${changes.length}):\n`);
    for (const change of changes) process.stdout.write(`  ${change}\n`);
  }
}

module.exports = { diffDependencies };
