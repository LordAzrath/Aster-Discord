'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const javascriptFiles = [
  'src/index.js','src/api-server.js','src/mcp-server.js','src/config.js','src/dashboard.js',
  'src/deploy-commands.js','src/services/api-credentials.js','src/services/approval-broker.js','src/services/mcp-api-client.js',
  'src/services/discord-service.js','src/services/event-engine.js','src/services/message-event-router.js','src/services/memory-store.js','src/services/sqlite-memory-store.js',
  'src/services/native-notification-bridge.js','src/services/openapi.js',
  'src/services/provider-contract.js','src/services/context-assembler.js','src/services/agent-runtime.js','src/services/agent-conversation-store.js','src/services/autonomy-policy.js',
  'public/dashboard.js','public/sw.js',
  ...fs.readdirSync(path.join(root,'test')).filter((name)=>name.endsWith('.js')).map((name)=>'test/'+name),
  ...fs.readdirSync(path.join(root,'scripts')).filter((name)=>name.endsWith('.js')).map((name)=>'scripts/'+name)
];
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
process.stdout.write('Aster syntax checks passed for '+process.platform+'.\n');
