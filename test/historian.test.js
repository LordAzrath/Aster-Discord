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
 const {historian}=fixture(t);assert.throws(()=>historian.timeline({guildId:OTHER}),/server Aster has joined/);assert.throws(()=>historian.coverage({guildId:OTHER}),/server Aster has joined/);
 assert.throws(()=>historian.timeline({guildId:GUILD,after:'not-a-date'}),/valid ISO/);assert.throws(()=>historian.timeline({guildId:GUILD,after:'2026-12-11T00:00:00Z',before:'2026-12-10T00:00:00Z'}),/after must not be later/);
});
test('Historian coverage reports actual capture totals and limitations',t=>{
 const {store,historian}=fixture(t);store.appendEvent('member.joined',{userId:'42345678901234567'},{guildId:GUILD});
 const coverage=historian.coverage({guildId:GUILD});assert.equal(coverage.events.total,1);assert.equal(coverage.messages.revisions,0);assert.equal(coverage.limits.gatewayOnly,true);
 assert.match(coverage.limits.deletedContent,/never reconstructed|cached message/i);
});


test('Historian reconciles captured revisions with live Discord history without duplicate messages',t=>{
 const {store,historian}=fixture(t);
 const captured={id:'32345678901234567',guildId:GUILD,channelId:CHANNEL,author:{id:'42345678901234567',username:'member',globalName:'Member',bot:false},content:'Captured hello',createdAt:new Date('2026-12-10T10:01:00.000Z'),editedAt:null,attachments:new Map(),embeds:[],reference:null};
 store.captureMessage(captured,'create');
 const result=historian.reconcile({guildId:GUILD,channelId:CHANNEL,liveMessages:[
  {id:captured.id,channelId:CHANNEL,content:'Captured hello',createdAt:captured.createdAt,author:{id:captured.author.id,username:'member',bot:false},attachments:[],embeds:[]},
  {id:'52345678901234567',channelId:CHANNEL,content:'Live only message',createdAt:new Date('2026-12-10T10:02:00.000Z'),author:{id:'42345678901234568',username:'other',bot:false},attachments:[],embeds:[]}
 ]});
 assert.equal(result.liveConfirmed,1);
 assert.equal(result.liveOnly,1);
 assert.equal(result.entries.filter(item=>item.messageId===captured.id).length,1);
 assert.equal(result.entries.find(item=>item.messageId===captured.id).liveConfirmed,true);
 assert.equal(result.entries.find(item=>item.messageId==='52345678901234567').source,'discord-live');
 assert.deepEqual(result.entries.map(item=>Date.parse(item.at)),result.entries.map(item=>Date.parse(item.at)).slice().sort((a,b)=>a-b));
});

test('Historian reconciliation selects the newest archived window before merging live messages',t=>{
 const {store,historian}=fixture(t);
 const base=Date.parse('2026-12-10T10:00:00.000Z');
 for(let index=0;index<250;index++){
  const id=String(32345678901234000n+BigInt(index));
  store.captureMessage({
   id,guildId:GUILD,channelId:CHANNEL,
   author:{id:'42345678901234567',username:'member',globalName:'Member',bot:false},
   content:'Archive message '+index,createdAt:new Date(base+index*1000),editedAt:null,
   attachments:new Map(),embeds:[],reference:null
  },'create');
 }
 const result=historian.reconcile({guildId:GUILD,channelId:CHANNEL,liveMessages:[],limit:200});
 assert.equal(result.archiveEntries,200);
 assert.equal(result.entries.length,200);
 assert.equal(result.entries[0].content,'Archive message 50');
 assert.equal(result.entries.at(-1).content,'Archive message 249');
});

test('Historian reports Gateway interruption intervals without claiming unknown content',t=>{
 const {store,historian}=fixture(t);
 store.appendEvent('gateway.disconnected',{shardId:0,code:1006},{guildId:GUILD,source:'gateway',observedAt:'2026-12-10T10:00:00.000Z'});
 store.appendEvent('gateway.resumed',{shardId:0,replayedEvents:12},{guildId:GUILD,source:'gateway',observedAt:'2026-12-10T10:01:30.000Z'});
 store.appendEvent('gateway.process-stopped',{signal:'SIGTERM'},{guildId:GUILD,source:'gateway',observedAt:'2026-12-10T11:00:00.000Z'});
 store.appendEvent('gateway.connected',{sessionStartedAt:'2026-12-10T12:00:00.000Z'},{guildId:GUILD,source:'gateway',observedAt:'2026-12-10T12:00:00.000Z'});
 const gaps=historian.coverage({guildId:GUILD}).limits.gatewayInterruptions;
 assert.equal(gaps.length,2);
 assert.equal(gaps[0].recovery,'gateway-resumed');
 assert.equal(gaps[0].possibleGap,false);
 assert.equal(gaps[0].replayedEvents,12);
 assert.equal(gaps[1].recovery,'new-session-connected');
 assert.equal(gaps[1].possibleGap,true);
});

test('Historian exports bounded history in JSON CSV and Markdown formats',t=>{
 const {store,historian}=fixture(t);
 store.captureMessage({id:'32345678901234567',guildId:GUILD,channelId:CHANNEL,author:{id:'42345678901234567',username:'member',bot:false},content:'Export me',createdAt:new Date('2026-12-10T10:01:00.000Z'),attachments:new Map(),embeds:[]},'create');
 const json=historian.exportTimeline({guildId:GUILD,format:'json'});
 const csv=historian.exportTimeline({guildId:GUILD,format:'csv'});
 const markdown=historian.exportTimeline({guildId:GUILD,format:'markdown'});
 assert.equal(JSON.parse(json.content).entries.length,1);
 assert.match(csv.content,/messageId/);
 assert.match(markdown.content,/Aster server history/);
 assert.throws(()=>historian.exportTimeline({guildId:GUILD,format:'xml'}),/format must be json, csv or markdown/);
});
