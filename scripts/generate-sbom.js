'use strict';

// Minimal CycloneDX SBOM generated from the committed package-lock.json.
// `npm sbom` cannot be used: Aster's four-part version (e.g. 1.3.6.4) is not
// a valid package-url version and npm aborts. The lockfile already carries
// exact versions and integrity hashes, which is everything an SBOM needs.

const fs = require('node:fs');
const path = require('node:path');

function integrityToHex(integrity) {
  // Lockfile integrity is "sha512-<base64>"; CycloneDX wants hex.
  const match = /^sha(256|384|512)-(.+)$/.exec(String(integrity || ''));
  if (!match) return null;
  return { alg: `SHA-${match[1]}`, content: Buffer.from(match[2], 'base64').toString('hex') };
}

function generateSbom(lock, pkg) {
  const components = [];
  for (const [location, entry] of Object.entries(lock.packages || {})) {
    if (!location || !entry || !entry.version) continue;
    const name = location.split('node_modules/').pop();
    const component = {
      type: 'library',
      name,
      version: entry.version,
      scope: entry.dev ? 'optional' : 'required',
    };
    if (entry.resolved) component.externalReferences = [{ type: 'distribution', url: entry.resolved }];
    const hash = integrityToHex(entry.integrity);
    if (hash) component.hashes = [hash];
    if (entry.license) component.licenses = [{ license: { name: String(entry.license) } }];
    components.push(component);
  }
  components.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    version: 1,
    metadata: {
      component: { type: 'application', name: pkg.name, version: pkg.version },
      tools: [{ vendor: 'Aster', name: 'generate-sbom.js', version: pkg.version }],
    },
    components,
  };
}

if (require.main === module) {
  const root = path.join(__dirname, '..');
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const output = process.argv[2];
  const sbom = JSON.stringify(generateSbom(lock, pkg), null, 2) + '\n';
  if (output) fs.writeFileSync(output, sbom);
  else process.stdout.write(sbom);
}

module.exports = { generateSbom };
