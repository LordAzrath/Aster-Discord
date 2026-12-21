'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const read=(file)=>fs.readFileSync(path.join(root,file),'utf8');
test('Windows command and MCP entry points exist',()=>{
  assert.match(read('Aster.cmd'),/windows\\aster\.ps1/);
  assert.match(read('Aster.ps1'),/windows\\aster\.ps1/);
  assert.match(read('windows/run-aster-mcp.ps1'),/src\/mcp-server\.js/);
  assert.match(read('windows/aster.ps1'),/127\.0\.0\.1:8787/);
  assert.match(read('windows/aster.ps1'),/127\.0\.0\.1:8788/);
  assert.match(read('windows/aster.ps1'),/ArgumentList.*Join-Path.*src/);
});
test('Windows runtime keeps API local and proposal approval documented',()=>{
  assert.doesNotMatch(read('windows/aster.ps1'),/0\.0\.0\.0/);
  assert.match(read('docs/WINDOWS.md'),/Supported MCP writes execute autonomously/);
  assert.match(read('docs/WINDOWS.md'),/127\.0\.0\.1/);
});
test('Windows CI builds self-contained desktop executable and package',()=>{
  const workflow=read('.github/workflows/windows-companion.yml');
  assert.match(workflow,/dotnet publish/);
  assert.match(workflow,/--self-contained true/);
  assert.match(workflow,/Aster-Windows-x64\.zip/);
});
test('Windows Companion supports opt-in tray residency and private pending-action notifications',()=>{
  const ui=read('windows/Program.cs');
  assert.match(ui,/NotifyIcon/);
  assert.match(ui,/Keep running in tray when window closes/);
  assert.match(ui,/Exit Aster Companion/);
  assert.match(ui,/System\.Windows\.Forms\.Timer/);
  assert.match(ui,/Interval=60_000/);
  assert.match(ui,/BuildHomeTab/);
  assert.match(ui,/ShowBalloonTip/);
  assert.match(ui,/CloseReason\.UserClosing/);
  assert.doesNotMatch(ui,/ShowBalloonTip\([^;]*action\.Preview/);
});

test('Windows Companion includes private chat and owner activity mode controls',()=>{
  const ui=read('windows/Program.cs');
  const api=read('windows/companion-api.ps1');
  assert.match(ui,/SendChat/);
  assert.match(ui,/Save mode/);
  assert.match(ui,/RefreshIdentity/);
  assert.match(ui,/agent-chat/);
  assert.match(ui,/modelInfo/);
  assert.match(ui,/modelLabel/);
  assert.match(ui,/model-confirmed/);
  assert.match(ui,/identity-mode/);
  assert.match(api,/agent-chat/);
  assert.match(api,/identity-status/);
  assert.match(api,/identity-mode/);
  assert.match(api,/sessionId = \$ActionId/);
  assert.match(api,/agent-chat-cancel/);
  assert.match(api,/agent-chat-activity/);
  assert.match(api,/agent-conversation-delete/);
});

test('Windows Companion API helper has complete identity command dispatch',()=>{
  const api=read('windows/companion-api.ps1');
  for(const command of ['actions','approve','reject','agent-status','agent-chat','identity-status','identity-mode','server-profile-get','server-profile','server-profile-clear']){
    assert.match(api,new RegExp('"' + command + '"'));
  }
  assert.equal((api.match(/"server-profile-clear"\s*\{/g)||[]).length,1);
  assert.doesNotMatch(api,/if\s*\(\$ActionId\s+-notmatch\s+'\^\\d\{17,20\}\s*$/m);
  assert.match(api,/ConvertFrom-Json -InputObject \$Confirmation/);
  assert.match(api,/127\.0\.0\.1:8788/);
});

test('Windows Companion exposes SQLite Memory status, verification and optimization',()=>{
  const ui=read('windows/Program.cs');
  const api=read('windows/companion-api.ps1');
  for(const label of ['Memory status','Verify Memory','Optimize Memory'])assert.ok(ui.includes(label));
  for(const command of ['memory-status','memory-verify','memory-optimize'])assert.ok(api.includes(command));
  assert.match(api,/127\.0\.0\.1:8788/);
});


test('Windows Companion exposes Dashboard and Memory Workspace and ships an install command',()=>{
 const ui=read('windows/Program.cs'),memory=read('public/memory-workspace.js'),installer=read('scripts/install-windows.ps1'),workflow=read('.github/workflows/windows-companion.yml'),readme=read('README.md');
 assert.match(ui,/Memory Workspace/);
 assert.match(ui,/127\.0\.0\.1:8787\/#memory/);
 assert.match(memory,/location.hash === '#memory'/);
 assert.match(installer,/Aster-Windows-x64-\$tag\.zip/);
 assert.match(installer,/SHA256SUMS\.txt/);
 assert.match(installer,/Get-FileHash/);
 assert.match(installer,/CreateShortcut/);
 assert.match(installer,/SetEnvironmentVariable\("Path",.*"User"\)/);
 assert.doesNotMatch(workflow,/action-gh-release/, 'windows-companion must not publish; publish-release.yml is the only publisher');
 assert.doesNotMatch(workflow,/continue-on-error: true/);
 assert.match(workflow,/actions\/upload-artifact@[0-9a-f]{40}/);
 assert.match(workflow,/tags: \["v\*"\]/);
  assert.ok(readme.includes('Source release: **' + require('../package.json').version + '**'));
});


test('Windows Companion mirrors Android navigation and has persistent appearance settings',()=>{
  const ui=read('windows/Program.cs'),project=read('windows/Companion.csproj'),readme=read('README.md'),doc=read('docs/WINDOWS.md');
  for(const tab of ['Home','Chat','Activity','Tools','Devices','Work','Code','Settings'])assert.ok(ui.includes('NewFlowPage("'+tab+'")')||ui.includes('new TabPage("'+tab+'")'),'missing tab '+tab);
  for(const theme of ['Minimal','Celestial','Fantasy','Aurora','Ember'])assert.ok(ui.includes('"'+theme+'"'));
  assert.match(ui,/Light/);assert.match(ui,/Ash Dark/);
  assert.match(ui,/Display density/);assert.match(ui,/defaultTab/);
  assert.match(ui,/companion-settings\.json/);
  assert.match(ui,/ApplySelectedTheme/);assert.match(ui,/SavePreferences/);
  assert.ok(project.includes('<Version>' + require('../package.json').version + '</Version>'));
  assert.ok(readme.includes('Source release: **' + require('../package.json').version + '**'));
  assert.ok(doc.includes('Aster on Windows — ' + require('../package.json').version));
});

test('Windows Tools tab dispatches Windows equivalents for Android local utilities',()=>{
  const ui=read('windows/Program.cs');
  for(const command of ['terminal','files','index','browse-index','clipboard','inbox','test-alerts','stop-alerts','app-update','memory-status','memory-verify','memory-optimize']){
    assert.ok(ui.includes('"'+command+'"'),'missing Windows tool '+command);
  }
  assert.match(ui,/OpenFileDialog/);assert.match(ui,/FolderBrowserDialog/);
  assert.match(ui,/Clipboard\.GetText/);assert.match(ui,/ShowBalloonTip/);
  assert.match(ui,/OpenPath\(folder\)/);
});

test('Windows workflow builds but never publishes a release',()=>{
  const workflow=read('.github/workflows/windows-companion.yml');
  assert.match(workflow,/permissions:\s*\n\s*contents: read/);
  assert.doesNotMatch(workflow,/contents: write/);
  assert.doesNotMatch(workflow,/action-gh-release/);
});

test('Windows Home exposes Android-style Open, Run, Update and Update App shortcuts',()=>{
 const ui=read('windows/Program.cs');
 for(const label of ['"Open"','"Run"','"Update"','"Update App"','"Start"','"Stop"','"Restart"','"Status"','"Logs"','"Dashboard"','"Shortcuts"'])assert.ok(ui.includes(label),'missing Home shortcut '+label);
 assert.match(ui,/command=="app-update"/);
});

test('Windows Companion now exposes native Work and Code parity surfaces',()=>{
 const ui=read('windows/Program.cs'),api=read('windows/companion-api.ps1');
 for(const tab of ['Work','Code'])assert.match(ui,new RegExp('NewFlowPage\\("'+tab+'"\\)'));
 assert.match(ui,/RefreshChatSessions/);assert.match(ui,/ForkChatSession/);assert.match(ui,/RenameChatSession/);assert.match(ui,/currentChatSessionId/);assert.match(ui,/RefreshChatStatus/);assert.match(ui,/StopChat/);assert.match(ui,/PollChatActivity/);assert.match(ui,/DeleteChatSession/);
 for(const label of ['Refresh chats','New chat','Rename','Delete chat','Continue in new chat','Check AI','■ Stop','Create task','Refresh tasks','Resume selected','Refresh files','View selected','Create file','Save edits','Delete selected','Schedule or send delivery','Reschedule'])assert.ok(ui.includes('"'+label+'"'),'missing '+label);
 for(const command of ['agent-conversations','agent-conversation','agent-conversation-rename','agent-conversation-fork','agent-conversation-delete','agent-chat-cancel','agent-chat-activity','tasks','task-create','task-resume','code-files','code-read','code-propose','deliveries','delivery-propose','delivery-approve','delivery-cancel','delivery-reschedule','delivery-resolve'])assert.ok(api.includes('"'+command+'"'),'missing API operation '+command);
 assert.match(api,/agent\/tasks/);assert.match(api,/code\/proposals/);
 assert.match(ui,/Keys\.D6/);assert.match(ui,/Keys\.D7/);
});

test('Windows command dispatcher reads the same command registry as Android',()=>{
 const ps=read('windows/aster.ps1'),installer=read('scripts/install-windows.ps1'),cmd=read('Aster.cmd');
 assert.match(ps,/aster-command-map\.json/);assert.match(ps,/update-app/);assert.match(ps,/Start-Aster/);
 assert.match(installer,/aster-command-map\.json/);assert.match(installer,/Aster.*\.cmd/);assert.match(installer,/Commands/);
 assert.match(cmd,/explorer\.exe/);assert.match(ps,/Ctrl\+6 Work/);assert.match(ps,/Ctrl\+7 Code/);
});


test('Windows Chat exposes a conditional jump-to-latest control',()=>{
  const ui=read('windows/Program.cs');
  assert.match(ui,/chatBottomButton/);
  assert.match(ui,/ScrollChatToBottom/);
  assert.match(ui,/UpdateChatBottomButton/);
  assert.match(ui,/GetPositionFromCharIndex/);
});


test('Windows Settings exposes the same Muse lifecycle controls as Android',()=>{
  const ui=read('windows/Program.cs'),dispatcher=read('windows/aster.ps1'),docs=read('docs/WINDOWS.md');
  for(const label of ['Muse status','Muse setup and connection details','Enable Muse and restart Aster','Disable Muse','Test Muse gateway','Revoke Muse credential','Pair Muse (one-time code)','Pause Muse writes','Resume Muse'])assert.ok(ui.includes(label),'missing Windows Muse setting '+label);
  for(const command of ['muse-status','muse-setup','muse-on','muse-off','muse-test','muse-revoke','muse-pair','muse-pause','muse-resume'])assert.ok(dispatcher.includes('"'+command+'"'),'missing Windows Muse command '+command);
  assert.match(docs,/Muse integration/);
  assert.match(docs,/127\.0\.0\.1:8790/);
});
