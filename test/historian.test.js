'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createMemoryStore}=require('../src/services/memory-store');
const {createHistorian}=require('../src/services/historian');
const GUILD='12345678901234567',OTHER='12345678901234568',CHANNEL='22345678901234567';
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'aster-historian-'));const store=createMemoryStore({root});const historian=createHistorian({memoryStore:store,allowedGuildIds:[GUILD]});t.after(()=>{store.close();fs.rmSync(root,{recursive:true,force:true});});return {store,historian};}
test('Historian timeline merges message revisions and structural events in time order',t=>{
 const {store,historian}=fixture(t);store.appendEvent('channel.created',{channelId:CHANNEL,name:'general'},{guildId:GUILD,observedAt:'2026-12-10T10:00:00.000Z'});
 const message={id:'32345678901234567',guildId:GUILD,channelId:CHANNEL,author:{id:'42345678901234567',username:'member',globalName:'Member',bot:false},content:'Hello Aster',createdAt:new Date('2026-12-10T10:01:00.000Z'),editedAt:null,attachments:new Map(),embeds:[],reference:null};
 store.captureMessage(message,'create');store.captureMessage({...message,content:'Hello Aster again',editedAt:new Date('2026-12-10T10:02:00.000Z')},'edit');store.captureDeletion({guildId:GUILD,channelId:CHANNEL,messageId:message.id});
 const result=historian.timeline({guildId:GUILD,channelId:CHANNEL,direction:'asc',limit:20});assert.equal(result.entries.length,4);
 assert.deepEqual(result.entries.map(x=>x.kind),['event','message-revision','message-revision','message-revision']);assert.equal(result.entries[3].type,'message.delete');
 assert.equal(result.entries[3].content,null);assert.equal(result.sampled,false);
});
test('Historian enforces guild scope and validates time bounds',t=>{
 const {historian}=fixture(t);assert.throws(()=>historian.timeline({guildId:OTHER}),/allowlisted server/);assert.throws(()=>historian.coverage({guildId:OTHER}),/allowlisted server/);
 assert.throws(()=>historian.timeline({guildId:GUILD,after:'not-a-date'}),/valid ISO/);assert.throws(()=>historian.timeline({guildId:GUILD,after:'2026-12-11T00:00:00Z',before:'2026-12-10T00:00:00Z'}),/after must not be later/);
});
test('Historian coverage reports actual capture totals and limitations',t=>{
 const {store,historian}=fixture(t);store.appendEvent('member.joined',{userId:'42345678901234567'},{guildId:GUILD});
 const coverage=historian.coverage({guildId:GUILD});assert.equal(coverage.events.total,1);assert.equal(coverage.messages.revisions,0);assert.equal(coverage.limits.gatewayOnly,true);
 assert.match(coverage.limits.deletedContent,/never reconstructed|cached message/i);
});
