'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
function collectFiles(directory) {
  const absolute = path.join(root, directory);
  if (!fs.existsSync(absolute)) return [];
  const found = [];
  for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
    const relative = path.posix.join(directory, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) found.push(...collectFiles(relative));
    else if (entry.isFile()) found.push(relative);
  }
  return found;
}

// Discover source and test files instead of maintaining a fragile hand-written
// list. This ensures newly added services, dashboard modules and tests are checked.
const javascriptFiles = ['src', 'public', 'scripts', 'test']
  .flatMap(collectFiles)
  .filter((file) => file.endsWith('.js'))
  .sort();
for (const file of javascriptFiles) {
  const result = spawnSync(process.execPath, ['--check', path.join(root,file)], { encoding:'utf8' });
  if (result.status !== 0) {
    process.stderr.write(result.stderr || result.stdout || ('Syntax check failed: '+file+'\n'));
    process.exit(result.status || 1);
  }
}
if (process.platform !== 'win32') {
  const bashFiles = fs.readdirSync(path.join(root,'scripts')).filter((name)=>name.endsWith('.sh'));
  for (const file of bashFiles) {
    const result = spawnSync('bash',['-n',path.join(root,'scripts',file)],{encoding:'utf8'});
    if (result.error && result.error.code === 'ENOENT') break;
    if (result.status !== 0) {
      process.stderr.write(result.stderr || ('Shell syntax check failed: '+file+'\n'));
      process.exit(result.status || 1);
    }
  }
}
const { checkVersionConsistency } = require('./check-version-consistency');
const versionCheck = checkVersionConsistency();
if (versionCheck.problems.length) {
  process.stderr.write('Version consistency check failed (package.json is ' + versionCheck.version + '):\n');
  for (const problem of versionCheck.problems) {
    process.stderr.write('  - ' + problem.surface + ': found ' + problem.found + ', expected ' + problem.expected + '\n');
  }
  process.exit(1);
}
process.stdout.write('Aster syntax and version-consistency checks passed for '+process.platform+' ('+versionCheck.version+').\n');
