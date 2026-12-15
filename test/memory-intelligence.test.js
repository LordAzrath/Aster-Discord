'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createMemoryStore}=require('../src/services/memory-store');
const {createMemoryWorkspace}=require('../src/services/memory-workspace');
const {createMemoryIntelligence,extractExplicitMemoryCandidate}=require('../src/services/memory-intelligence');
const OWNER='45678901234567890',OTHER='45678901234567891',GUILD='12345678901234567',CHANNEL='22345678901234567';
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'aster-intelligence-'));const store=createMemoryStore({root,ownerUserIds:[OWNER]});const workspace=createMemoryWorkspace({memoryStore:store,ownerUserIds:[OWNER],allowedGuildIds:[GUILD]});const intelligence=createMemoryIntelligence({memoryStore:store,memoryWorkspace:workspace,ownerUserIds:[OWNER],allowedGuildIds:[GUILD],now:()=>new Date('2026-12-10T12:00:00.000Z')});t.after(()=>{store.close();fs.rmSync(root,{recursive:true,force:true});});return {store,workspace,intelligence};}
function message({authorId=OWNER,content='Aster, remember that I prefer concise responses.',guildId=GUILD,id='32345678901234567',type=0}={}){return {id,guildId:guildId||null,channelId:CHANNEL,author:{id:authorId,bot:false},content,channel:{id:CHANNEL,type},createdAt:new Date('2026-12-10T11:00:00.000Z')};}
test('explicit owner memory cue saves immediately without a review queue',t=>{
 const {workspace,intelligence}=fixture(t);const result=intelligence.observeMessage(message());assert.equal(result.status,'saved');
 const proposal=workspace.getQueue(OWNER)[0];assert.equal(proposal.status,'approved');assert.equal(proposal.payload.scope,'server');assert.equal(proposal.payload.source,'explicit-owner-discord-memory-cue');
 assert.match(proposal.payload.body,/Message ID: 32345678901234567/);assert.equal(workspace.list({scope:'server',guildId:GUILD},OWNER).total,1);assert.equal(result.recordId,workspace.list({scope:'server',guildId:GUILD},OWNER).records[0].id);
});
test('private DM cues save to owner scope and ordinary messages are ignored',t=>{
 const {workspace,intelligence}=fixture(t);assert.equal(intelligence.observeMessage(message({guildId:null,type:1,id:'42345678901234567'} )).status,'saved');
 assert.equal(workspace.getQueue(OWNER)[0].payload.scope,'user');assert.equal(workspace.getQueue(OWNER)[0].payload.userId,undefined);
 assert.equal(intelligence.observeMessage(message({content:'I prefer concise replies.'})).reason,'no-explicit-memory-cue');
});
test('non-owner messages, unjoined servers and credential-like cues cannot enter Memory',t=>{
 const {intelligence}=fixture(t);assert.equal(intelligence.observeMessage(message({authorId:OTHER})).reason,'not-owner-authored');
 assert.equal(intelligence.observeMessage(message({guildId:OTHER})).reason,'server-not-joined');
 assert.equal(intelligence.observeMessage(message({content:'Aster, remember that my API key is abcdefghijklmnop.'})).reason,'sensitive-credential');
 assert.equal(extractExplicitMemoryCandidate('remember that my password is hunter2').rejected,'sensitive-credential');
});
test('same source message cannot create duplicate Memory records',t=>{
 const {intelligence}=fixture(t);assert.equal(intelligence.observeMessage(message()).status,'saved');assert.equal(intelligence.observeMessage(message()).status,'duplicate');
});
