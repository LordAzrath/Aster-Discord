'use strict';

// Single source of truth for the Aster release version: package.json.
// Every other surface that prints a version must match it exactly, so a
// release bump is one mechanical edit per file below and `npm run check`
// fails until they all agree. Historical release notes under docs/ASTER-*.md
// and older CHANGELOG entries are intentionally not checked.

const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

function read(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

function firstMatch(text, pattern) {
  const match = text.match(pattern);
  return match ? match[1] : null;
}

// Returns a list of { surface, found } mismatches; empty means consistent.
function checkVersionConsistency(readFile = read) {
  const pkg = JSON.parse(readFile('package.json'));
  const version = pkg.version;
  const problems = [];
  const expect = (surface, found) => {
    if (found !== version) problems.push({ surface, found: found ?? '(missing)', expected: version });
  };
  const expectContains = (surface, text, needle) => {
    if (!text.includes(needle)) problems.push({ surface, found: `(missing "${needle}")`, expected: version });
  };

  const lock = JSON.parse(readFile('package-lock.json'));
  expect('package-lock.json version', lock.version);
  expect('package-lock.json packages[""].version', lock.packages?.['']?.version);

  const gradle = readFile('android-floating/app/build.gradle.kts');
  expect('Android versionName', firstMatch(gradle, /versionName\s*=\s*"([^"]+)"/));
  expect('Android build.gradle.kts release comment', firstMatch(gradle, /\/\/\s*([0-9][0-9A-Za-z.]*)\s+coordinated/));
  const versionCode = firstMatch(gradle, /versionCode\s*=\s*(\d+)/);
  if (!versionCode || Number(versionCode) < 1) {
    problems.push({ surface: 'Android versionCode', found: versionCode ?? '(missing)', expected: 'a positive integer, increased every release' });
  }

  const csproj = readFile('windows/Companion.csproj');
  for (const tag of ['Version', 'AssemblyVersion', 'FileVersion', 'InformationalVersion']) {
    expect(`Windows Companion <${tag}>`, firstMatch(csproj, new RegExp(`<${tag}>([^<]+)</${tag}>`)));
  }

  const readme = readFile('README.md');
  expect('README source release', firstMatch(readme, /Source release:\s*\*\*([^*]+)\*\*/));
  expectContains('README release line (Android version code)', readme,
    versionCode ? `(version code **${versionCode}**)` : '(version code');

  expect('android-floating/README.md title',
    firstMatch(readFile('android-floating/README.md'), /^# Aster Companion App\s+(\S+)/m));
  expect('docs/WINDOWS.md title',
    firstMatch(readFile('docs/WINDOWS.md'), /^# Aster on Windows —\s+(\S+)/m));

  const dashboard = readFile('public/dashboard.html');
  expect('dashboard <title>', firstMatch(dashboard, /<title>Aster\s+(\S+)\s+·/));
  expect('dashboard eyebrow', firstMatch(dashboard, /ASTER\s+(\S+)\s+·\s+LOCAL CONTROL CENTRE/));

  const manifest = JSON.parse(readFile('public/manifest.webmanifest'));
  expect('manifest name', firstMatch(manifest.name || '', /^Aster Companion\s+(\S+)$/));

  expect('service worker cache name',
    firstMatch(readFile('public/sw.js'), /const CACHE='aster-static-([^']+)'/));

  expect('CHANGELOG latest heading',
    firstMatch(readFile('CHANGELOG.md'), /^##\s+(\S+)\s+—/m));

  return { version, versionCode: versionCode ? Number(versionCode) : null, problems };
}

if (require.main === module) {
  const { version, problems } = checkVersionConsistency();
  if (problems.length) {
    process.stderr.write(`Version consistency check failed (package.json is ${version}):\n`);
    for (const problem of problems) {
      process.stderr.write(`  - ${problem.surface}: found ${problem.found}, expected ${problem.expected}\n`);
    }
    process.exit(1);
  }
  process.stdout.write(`Version consistency check passed for ${version}.\n`);
}

module.exports = { checkVersionConsistency };
