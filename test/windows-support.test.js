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
  assert.match(read('docs/WINDOWS.md'),/MCP writes remain proposals/);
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
  assert.match(ui,/Height=180/);
  assert.match(ui,/ShowBalloonTip/);
  assert.match(ui,/newCount/);
  assert.match(ui,/CloseReason\.UserClosing/);
  assert.doesNotMatch(ui,/ShowBalloonTip\([^;]*action\.Preview/);
});

test('Windows Companion exposes authenticated private chat without bypassing runtime provider policy',()=>{
  const ui=read('windows/Program.cs');
  const api=read('windows/companion-api.ps1');
  assert.match(ui,/Private Aster Chat/);
  assert.match(ui,/SendChat/);
  assert.match(ui,/RefreshAgentStatus/);
  assert.match(ui,/New temporary conversation started/);
  assert.match(ui,/RunPowerShell\\(script,30,"chat"/);
  assert.match(ui,/Math\\.Clamp\\(timeoutSeconds,5,600\\)/);
  assert.match(api,/ValidateSet\("actions","approve","reject","agent-status","chat"\)/);
  assert.match(api,/agent\/status/);
  assert.match(api,/agent\/chat/);
  assert.match(api,/companion-token\.dpapi/);
  assert.match(api,/127\.0\.0\.1:8788/);
  assert.match(read('windows/Companion.csproj'),/<Version>1\.2\.3<\/Version>/);
});
