'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {ensureApiCredentials,hashToken}=require('../src/services/api-credentials');

test('Windows Companion receives an independent proposal-review credential',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'aster-win-companion-'));
  try{
    const file=path.join(dir,'api-credentials.json');
    const value=ensureApiCredentials(file);
    const bootstrap=fs.readFileSync(path.join(dir,'api-companion-windows-bootstrap'),'utf8').trim();
    assert.match(bootstrap,/^[a-f0-9]{64}$/);
    assert.equal(value.companionWindows.tokenHash,hashToken(bootstrap));
    assert.deepEqual(value.companionWindows.scopes,['read','review','approve','reject']);
    assert.notEqual(value.companionWindows.tokenHash,value.companion.tokenHash);
    const second=ensureApiCredentials(file);
    assert.equal(second.companionWindows.tokenHash,value.companionWindows.tokenHash);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
