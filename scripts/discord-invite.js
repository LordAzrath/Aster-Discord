'use strict';

// Print a least-privilege Discord invite URL for Aster.
// Usage: node scripts/discord-invite.js <applicationId> [preset...] [--guild <guildId>]
// Presets: core (default), moderation, structure, insights. Administrator is
// never included. See docs/PERMISSIONS.md.
const { PRESETS, presetPermissions, permissionBitfield, buildInviteUrl } = require('../src/services/discord-permissions');

function main(argv) {
  const args = [...argv];
  let guildId = null;
  const guildIndex = args.indexOf('--guild');
  if (guildIndex !== -1) {
    guildId = args[guildIndex + 1] || null;
    args.splice(guildIndex, 2);
  }
  const [applicationId, ...presets] = args;
  if (!applicationId || presets.includes('--help') || applicationId === '--help') {
    console.log('Usage: node scripts/discord-invite.js <applicationId> [preset...] [--guild <guildId>]');
    for (const [name, preset] of Object.entries(PRESETS)) console.log('  ' + name + ': ' + preset.description);
    return applicationId ? 0 : 1;
  }
  const chosen = presets.length ? presets : ['core'];
  console.log('Presets: ' + chosen.join(', '));
  console.log('Permissions: ' + presetPermissions(chosen).join(', '));
  console.log('Permission bitfield: ' + permissionBitfield(chosen).toString());
  console.log(buildInviteUrl({ applicationId, presets: chosen, guildId }));
  return 0;
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (error) { console.error(String(error?.message || error)); process.exitCode = 1; }
}

module.exports = { main };
