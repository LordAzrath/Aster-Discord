'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {ensureApiCredentials,hashToken,OWNER_SCOPES}=require('../src/services/api-credentials');

test('Windows Companion receives an independent proposal-review credential',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'aster-win-companion-'));
  try{
    const file=path.join(dir,'api-credentials.json');
    const value=ensureApiCredentials(file);
    const bootstrap=fs.readFileSync(path.join(dir,'api-companion-windows-bootstrap'),'utf8').trim();
    assert.match(bootstrap,/^[a-f0-9]{64}$/);
    assert.equal(value.companionWindows.tokenHash,hashToken(bootstrap));
    assert.deepEqual(value.companionWindows.scopes,[...OWNER_SCOPES]);
    assert.ok(value.companionWindows.scopes.includes('propose'),'Windows Companion can create Code/delivery proposals');
    assert.notEqual(value.companionWindows.tokenHash,value.companion.tokenHash);
    const second=ensureApiCredentials(file);
    assert.equal(second.companionWindows.tokenHash,value.companionWindows.tokenHash);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});


test('Windows Companion migration adds its own token without rotating Android Companion',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'aster-win-migrate-'));
  try{
    const file=path.join(dir,'api-credentials.json');
    const androidToken='a'.repeat(64);
    fs.writeFileSync(file,JSON.stringify({
      version:2,
      mcp:{token:'b'.repeat(64),scopes:['read','propose']},
      rest:{token:'c'.repeat(64),scopes:['read','propose']},
      companion:{tokenHash:hashToken(androidToken),scopes:['read','review','approve','reject']}
    }));
    const migrated=ensureApiCredentials(file);
    assert.equal(migrated.companion.tokenHash,hashToken(androidToken));
    const windowsBootstrap=fs.readFileSync(path.join(dir,'api-companion-windows-bootstrap'),'utf8').trim();
    assert.equal(migrated.companionWindows.tokenHash,hashToken(windowsBootstrap));
    assert.notEqual(migrated.companionWindows.tokenHash,migrated.companion.tokenHash);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
