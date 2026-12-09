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
