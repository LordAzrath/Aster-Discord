const token=document.querySelector('meta[name="aster-dashboard-token"]').content;
const headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'};
let latest=[],filter='all',state=null,selectedReply=null,messageCursor=null,messageChannel=null,messageItems=[];
const $=id=>document.getElementById(id);
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function notice(msg){$('notice').textContent=msg;$('notice').classList.add('show');setTimeout(()=>$('notice').classList.remove('show'),5000);}
let sessionExpired=false;
async function api(url,options={}){const r=await fetch(url,{...options,headers:{...headers,...options.headers}});const d=await r.json();if(r.status===401){sessionExpired=true;notice('Dashboard session expired. Close and reopen the dashboard to reconnect.');throw new Error('Dashboard session expired.');}if(!r.ok)throw new Error(d.error||'Request failed');return d;}
function setHTML(id,markup){const el=$(id);if(!el||el.innerHTML===markup)return;const pageY=window.scrollY,scrollTop=el.scrollTop,scrollLeft=el.scrollLeft;el.innerHTML=markup;el.scrollTop=scrollTop;el.scrollLeft=scrollLeft;window.scrollTo(0,pageY);}
function renderActivity(){const query=$('activitySearch').value.trim().toLowerCase();const source=filter==='alerts'?latest.filter(x=>x.alert):filter==='errors'?latest.filter(x=>['error','critical'].includes(x.severity)):filter==='connections'?latest.filter(x=>x.category==='connection'):filter==='warnings'?latest.filter(x=>x.severity==='warning'):filter==='reactions'?latest.filter(x=>String(x.eventType||x.category||'').includes('reaction')):latest;const items=source.filter(x=>[x.author,x.guildName,x.channelName,x.content,x.title,x.category,x.severity].some(v=>String(v||'').toLowerCase().includes(query)));const markup=items.length?items.map(x=>'<article class="item"><div class="item-head"><strong>'+esc(x.title||x.author||'Activity')+'</strong><small>'+esc(x.guildName||'Aster')+' · '+esc(x.channelName||x.category||'event')+' · '+esc(x.time||x.timestamp||'')+'</small></div><p>'+esc(x.content||x.body||'')+'</p><div class="actions">'+(x.channelId&&x.messageId?'<button class="btn secondary" data-reply="'+esc(x.channelId)+'" data-message="'+esc(x.messageId)+'">Reply</button>':'')+(x.channelId?'<button class="btn secondary" data-use-channel="'+esc(x.channelId)+'">Use channel</button>':'')+(x.severity?'<span class="pill">'+esc(x.severity)+'</span>':'')+(x.status?'<span class="pill">'+esc(x.status)+'</span>':'')+(x.unread?'<span class="pill online">Unread</span>':'')+(x.alert?'<span class="pill online">Aster alert</span>':'')+'</div></article>').join(''):'<div class="empty">'+(query?'No matching activity.':'Nothing in this activity filter yet.')+'</div>';setHTML('activity',markup);}
function renderMessages(items,guildId,channelId){$('discordMessages').innerHTML=items.length?items.map(m=>'<article class="item"><div class="item-head"><strong>'+esc(m.author)+(m.bot?' · bot':'')+'</strong><small>'+esc(m.time)+'</small></div><p>'+esc(m.content||'[No text content]')+'</p>'+(m.embeds||[]).map(e=>'<div class="item"><strong>'+esc(e.title||'Embed')+'</strong><p>'+esc(e.description||'')+'</p>'+(e.image?'<img src="'+esc(e.image)+'" alt="Embed media" loading="lazy" style="max-width:100%;border-radius:12px">':'')+(e.url?'<p><a href="'+esc(e.url)+'" target="_blank" rel="noopener noreferrer">Open embed link</a></p>':'')+'</div>').join('')+(m.attachments||[]).map(a=>'<p><a href="'+esc(a.url)+'" target="_blank" rel="noopener noreferrer">'+esc(a.name||'Attachment')+'</a></p>').join('')+(m.stickers||[]).map(s=>'<span class="pill">'+esc(s.name)+' sticker</span>').join('')+'<div class="actions">'+(m.reactions||[]).map(r=>'<button class="btn secondary" data-react="'+esc(m.id)+'" data-emoji="'+esc(r.emoji)+'">'+esc(r.emoji)+' '+r.count+(r.me?' ✓':'')+'</button>').join('')+(m.components||[]).map(row=>(row.components||[]).map(component=>'<span class="pill">'+esc(component.label||'Embedded button')+(component.disabled?' · disabled':' · visible only')+'</span>').join('')).join('')+'<button class="btn secondary" data-browse-reply="'+esc(m.id)+'">Reply</button><button class="btn secondary" data-react="'+esc(m.id)+'" data-emoji="👍">👍</button><button class="btn secondary" data-react="'+esc(m.id)+'" data-emoji="❤️">❤️</button>'+(m.authorId&&m.authorId===state?.userId?'<button class="btn secondary" data-edit-message="'+esc(m.id)+'">Edit Aster message</button><button class="btn secondary" data-delete-message="'+esc(m.id)+'">Delete Aster message</button>':'')+'<a href="https://discord.com/channels/'+esc(guildId)+'/'+esc(channelId)+'/'+esc(m.id)+'" target="_blank" rel="noopener noreferrer">Open in Discord</a></div></article>').join(''):'<div class="empty">No messages found.</div>';}
function render(){if(!state)return;latest=state.activity||[];
const serverOptions='<option value="">Choose a server…</option>'+(state.servers||[]).filter(x=>x.allowed).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join('');
for(const id of ['serverInspect','memberServer','identityServer']){const el=$(id);if(el&&el.dataset.optionsMarkup!==serverOptions){const old=el.value;el.innerHTML=serverOptions;el.dataset.optionsMarkup=serverOptions;if((state.servers||[]).some(x=>x.id===old&&x.allowed))el.value=old;}}
const parentOptions='<option value="">Choose a channel…</option>'+(state.channels||[]).filter(c=>[0,5,15].includes(c.type)).map(c=>'<option value="'+esc(c.id)+'">#'+esc(c.name)+' · '+esc(c.guildName)+(c.type===15?' · Forum':'')+'</option>').join('');
const parent=$('threadParent');if(parent&&parent.dataset.optionsMarkup!==parentOptions){const old=parent.value;parent.innerHTML=parentOptions;parent.dataset.optionsMarkup=parentOptions;if((state.channels||[]).some(c=>c.id===old))parent.value=old;}const online=state.status==='online';$('connection').textContent=online?'● Connected':'○ Offline';$('connection').className='pill '+(online?'online':'');$('botStatus').textContent=online?'Online':'Offline';$('botName').textContent=state.username||'Aster not connected';$('latency').textContent=state.latency==null?'—':state.latency+' ms';$('provider').textContent=state.provider||'Mock';$('uptime').textContent=formatUptime(state.uptimeSeconds);$('alertCount').textContent=latest.filter(x=>x.alert).length;
setHTML('servers',state.servers.length?state.servers.map(s=>'<div class="server"><span>'+esc(s.name)+'</span><span class="muted">'+(s.allowed?'Allowed':'Blocked')+'</span></div>').join(''):'<div class="empty">No servers found.</div>');
const visible=state.channels.filter(c=>(c.name+' '+c.guildName).toLowerCase().includes($('channelSearch').value.toLowerCase()));setHTML('channels',visible.length?visible.map(c=>'<div class="channel"><span>#'+esc(c.name)+' <small>'+esc(c.guildName)+'</small></span><button class="btn secondary" data-use-channel="'+esc(c.id)+'">Select</button></div>').join(''):'<div class="empty">No accessible channels.</div>');
const select=$('channel'),previous=select.value,query=$('channelSearch').value.toLowerCase();const sendOptions='<option value="">Choose a channel…</option>'+state.channels.filter(c=>c.canSend&&[0,5,10,11,12].includes(c.type)&&(c.name+' '+c.guildName).toLowerCase().includes(query)).map(c=>'<option value="'+esc(c.id)+'">#'+esc(c.name)+' · '+esc(c.guildName)+'</option>').join('');if(select.dataset.optionsMarkup!==sendOptions){select.innerHTML=sendOptions;select.dataset.optionsMarkup=sendOptions;}if(state.channels.some(c=>c.id===previous))select.value=previous;
const browse=$('browseChannel'),oldBrowse=browse.value;const browseOptions='<option value="">Choose a readable channel…</option>'+state.channels.filter(c=>c.canRead&&[0,5,10,11,12].includes(c.type)).map(c=>'<option value="'+esc(c.id)+'">#'+esc(c.name)+' · '+esc(c.guildName)+'</option>').join('');if(browse.dataset.optionsMarkup!==browseOptions){browse.innerHTML=browseOptions;browse.dataset.optionsMarkup=browseOptions;}if(state.channels.some(c=>c.id===oldBrowse&&c.canRead))browse.value=oldBrowse;
setHTML('authorisedUsers',(state.authorisedUsers||[]).map(id=>'<div class="server"><span>'+esc(id)+'</span><span class="muted">'+(state.ownerUserIds.includes(id)?'Owner':'Authorised')+'</span></div>').join('')||'<div class="empty">No authorised users.</div>');
setHTML('allowedServers',(state.servers||[]).map(s=>'<div class="server"><span>'+esc(s.name)+'</span><span class="muted">'+(s.allowed?'Allowed':'Blocked')+'</span></div>').join('')||'<div class="empty">No servers.</div>');
renderActivity();}
function formatUptime(s){if(s==null)return '—';const d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60);return d?d+'d '+h+'h':h?h+'h '+m+'m':m+'m';}
let refreshInFlight=false,pollTimer=null;
function scheduleRefresh(delay=5000){clearTimeout(pollTimer);if(!sessionExpired&&!document.hidden)pollTimer=setTimeout(refresh,delay);}
async function refresh(){if(refreshInFlight||sessionExpired||document.hidden)return;refreshInFlight=true;try{state=await api('/api/state');render();}catch(e){$('connection').textContent='Dashboard error';if(!sessionExpired)notice(e.message);}finally{refreshInFlight=false;scheduleRefresh();}}
const notificationPreferenceIds={'direct-message':'notifyDirectMessage',mention:'notifyMention',reply:'notifyReply',reaction:'notifyReaction',error:'notifyError',warning:'notifyWarning',connection:'notifyConnection',diagnostic:'notifyDiagnostic'};
async function loadNotificationSettings(){const status=$('notificationSettingsStatus');try{const data=await api('/api/notification-settings');for(const [category,id] of Object.entries(notificationPreferenceIds))$(id).checked=data.categories?.[category]!==false;const enabled=Object.values(data.categories||{}).filter(Boolean).length;const total=Object.keys(notificationPreferenceIds).length;if(status)status.textContent=data.saved?'Loaded saved settings · '+enabled+'/'+total+' categories enabled':'Using defaults · '+enabled+'/'+total+' categories enabled';}catch(e){if(status)status.textContent='Could not load saved settings: '+e.message;notice(e.message);}}
async function saveNotificationSettings(){const button=$('saveNotificationSettings'),status=$('notificationSettingsStatus');button.disabled=true;if(status)status.textContent='Saving…';try{const categories={};for(const [category,id] of Object.entries(notificationPreferenceIds))categories[category]=$(id).checked;const result=await api('/api/notification-settings',{method:'POST',body:JSON.stringify({categories})});if(!result.saved)throw new Error('The server did not confirm that preferences were saved.');const enabled=result.enabledCount??Object.values(result.categories||{}).filter(Boolean).length;const disabled=result.disabledCount??(Object.keys(categories).length-enabled);if(status)status.textContent='Saved on this device · '+enabled+' enabled · '+disabled+' disabled';notice('Notification preferences saved and applied to new events.');}catch(e){if(status)status.textContent='Save failed: '+e.message;notice(e.message);}finally{button.disabled=false;}}
async function loadHealth(){const button=$('checkHealth');if(button)button.disabled=true;try{const h=await api('/api/health');const e=h.events||{},n=h.notifications||{};const reasons={'token-missing':'Token missing · Companion → Connect alerts','token-invalid':'Token invalid · reconnect alerts','companion-unreachable':'Companion bridge offline · open Companion and reconnect alerts','companion-rejected':'Companion rejected the bridge · check notification permissions','response-error':'Bridge response failed · reconnect alerts','not-configured':'Notification bridge not configured'};const alertStatus=n.connected?'Connected':(reasons[n.reason]||String(n.reason||'Unavailable').replace(/-/g,' '))+(n.statusCode?' · HTTP '+n.statusCode:'');const preferences=h.notificationPreferences||{};const enabled=Object.values(preferences).filter(Boolean).length;const rows=[['Discord Gateway',h.gateway?.connected?'Connected':'Disconnected',Boolean(h.gateway?.connected)],['Android alerts',alertStatus,Boolean(n.connected)],['Notification settings',enabled+'/'+Object.keys(notificationPreferenceIds).length+' categories enabled',true],['Runtime',(h.runtime?.nodeVersion||'Unknown')+' · '+formatUptime(h.runtime?.uptimeSeconds),true],['Memory',Math.round((h.runtime?.memoryBytes||0)/1048576)+' MB RSS · '+Math.round((h.runtime?.heapUsedBytes||0)/1048576)+' MB heap',true],['Events',String(e.buffered||0)+' buffered · '+String(e.unread||0)+' unread',true],['Notifications',String(e.delivered||0)+' accepted by Companion · '+String(e.failed||0)+' failed · '+String(e.rateLimited||0)+' rate-limited',(e.failed||0)===0]];$('healthDetails').innerHTML=rows.map(r=>'<div class="server"><span>'+esc(r[0])+'</span><strong class="'+(r[2]?'':'muted')+'">'+esc(r[1])+'</strong></div>').join('');}catch(e){$('healthDetails').innerHTML='<div class="empty">Health check failed: '+esc(e.message)+'</div>';}finally{if(button)button.disabled=false;}}
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(pollTimer);else scheduleRefresh(250);});
async function loadMemoryStatus(){
  try{
    const result=await api('/api/memory/status'),m=result.memory||{};
    const mb=(Number(m.databaseBytes||0)/1048576).toFixed(2);
    const rows=[
      ['Storage engine',String(m.backend||'Unknown').toUpperCase()],
      ['Schema version',String(m.schemaVersion??'Unknown')],
      ['Database size',mb+' MB'],
      ['Curated records',String(m.records??0)],
      ['Historian events',String(m.events??0)],
      ['Archived messages',String(m.messages??0)],
      ['Server snapshots',String(m.snapshots??0)],
      ['Full-text search',m.fullTextSearch?'FTS5 enabled':'Fallback search']
    ];
    $('memoryDetails').innerHTML=rows.map(x=>'<div class="server"><span>'+esc(x[0])+'</span><strong>'+esc(x[1])+'</strong></div>').join('');
    $('memoryMaintenanceStatus').textContent='Database ready · private local storage · no cloud sync';
  }catch(error){$('memoryDetails').innerHTML='<div class="empty">Memory status unavailable: '+esc(error.message)+'</div>';$('memoryMaintenanceStatus').textContent='Could not read database status.';}
}
async function runMemoryMaintenance(action){
  const verify=action==='verify',button=$(verify?'verifyMemory':'optimizeMemory');
  button.disabled=true;$('memoryMaintenanceStatus').textContent=verify?'Checking SQLite integrity…':'Optimizing SQLite indexes…';
  try{
    const result=await api('/api/memory/'+action,{method:'POST',body:JSON.stringify({})});
    if(verify&&!result.ok)throw new Error('SQLite integrity check reported a problem: '+(result.checks||[]).join(', '));
    $('memoryMaintenanceStatus').textContent=verify?'Integrity check passed · SQLite database is healthy.':'SQLite optimization completed.';
    await loadMemoryStatus();
  }catch(error){$('memoryMaintenanceStatus').textContent=(verify?'Verification failed: ':'Optimization failed: ')+error.message;notice(error.message);}
  finally{button.disabled=false;}
}
async function loadMessages(older=false){const id=$('browseChannel').value;if(!id){notice('Choose a channel first.');return;}if(!older||messageChannel!==id){messageItems=[];messageCursor=null;messageChannel=id;older=false;}try{const params=new URLSearchParams({channelId:id,limit:'100'});if(older&&messageCursor)params.set('before',messageCursor);const result=await api('/api/messages?'+params.toString());messageItems=older?[...(result.messages||[]),...messageItems]:(result.messages||[]);messageCursor=result.nextBefore||null;$('loadOlder').disabled=!result.hasMore;const channel=state.channels.find(c=>c.id===id);renderLoadedMessages(channel?.guildId||'',id);}catch(e){notice(e.message);}}
function renderLoadedMessages(guildId,channelId){const query=$('messageSearch').value.trim().toLowerCase(),after=$('messageAfter').value,before=$('messageBefore').value;const filtered=messageItems.filter(m=>(!query||(m.author+' '+m.content).toLowerCase().includes(query))&&(!after||String(m.createdAt||'').slice(0,10)>=after)&&(!before||String(m.createdAt||'').slice(0,10)<=before));renderMessages(filtered,guildId,channelId);}
$('activity').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.useChannel){$('channel').value=b.dataset.useChannel;selectedReply=null;$('send').textContent='Send message';$('sendStatus').textContent='';$('message').focus();}if(b.dataset.reply){$('channel').value=b.dataset.reply;selectedReply=b.dataset.message;$('send').textContent='Reply to message';$('sendStatus').textContent='Replying to selected message';$('message').focus();}});
$('discordMessages').addEventListener('click',async e=>{const react=e.target.closest('[data-react]');if(react){try{await api('/api/react',{method:'POST',body:JSON.stringify({channelId:$('browseChannel').value,messageId:react.dataset.react,emoji:react.dataset.emoji})});notice('Reaction added.');await loadMessages();}catch(err){notice(err.message);}return;}const edit=e.target.closest('[data-edit-message]');if(edit){const content=window.prompt('Edit Aster message (up to 2,000 characters):');if(content===null)return;try{await api('/api/message/edit',{method:'POST',body:JSON.stringify({channelId:$('browseChannel').value,messageId:edit.dataset.editMessage,content})});notice('Aster message edited.');await loadMessages();}catch(err){notice(err.message);}return;}const remove=e.target.closest('[data-delete-message]');if(remove){if(!confirm('Delete this message authored by Aster? This cannot be undone.'))return;try{await api('/api/message/delete',{method:'POST',body:JSON.stringify({channelId:$('browseChannel').value,messageId:remove.dataset.deleteMessage})});notice('Aster message deleted.');await loadMessages();}catch(err){notice(err.message);}return;}const b=e.target.closest('[data-browse-reply]');if(!b)return;$('channel').value=$('browseChannel').value;selectedReply=b.dataset.browseReply;$('send').textContent='Reply to message';$('sendStatus').textContent='Replying to Discord message '+selectedReply;$('message').focus();});
$('channels').addEventListener('click',e=>{const b=e.target.closest('[data-use-channel]');if(b){$('channel').value=b.dataset.useChannel;selectedReply=null;$('send').textContent='Send message';$('sendStatus').textContent='';$('message').focus();}});
$('activitySearch').addEventListener('input',renderActivity);$('loadOlder').addEventListener('click',()=>loadMessages(true));$('messageSearch').addEventListener('input',()=>{if(messageChannel){const channel=state?.channels?.find(c=>c.id===messageChannel);renderLoadedMessages(channel?.guildId||'',messageChannel);}});$('messageAfter').addEventListener('change',()=>{if(messageChannel){const channel=state?.channels?.find(c=>c.id===messageChannel);renderLoadedMessages(channel?.guildId||'',messageChannel);}});$('messageBefore').addEventListener('change',()=>{if(messageChannel){const channel=state?.channels?.find(c=>c.id===messageChannel);renderLoadedMessages(channel?.guildId||'',messageChannel);}});
$('channelSearch').addEventListener('input',()=>{if(!state)return;const q=$('channelSearch').value.toLowerCase();const select=$('channel'),current=select.value;select.innerHTML='<option value="">Choose a channel…</option>'+state.channels.filter(c=>c.canSend&&(c.name+' '+c.guildName).toLowerCase().includes(q)).map(c=>'<option value="'+esc(c.id)+'">#'+esc(c.name)+' · '+esc(c.guildName)+'</option>').join('');if(state.channels.some(c=>c.id===current))select.value=current;});
async function loadLogs(){try{const result=await api('/api/logs');$('serviceLogs').textContent=(result.logs||[]).map(x=>'=== '+x.name+' ===\n'+(x.lines||'(empty)')).join('\n\n')||'No log files found yet.';}catch(e){$('serviceLogs').textContent='Could not load logs: '+e.message;}}
$('refresh').addEventListener('click',refresh);
$('markRead').addEventListener('click',async()=>{try{await api('/api/events/read',{method:'POST',body:JSON.stringify({})});await refresh();notice('Activity marked as read.');}catch(e){notice(e.message);}});
$('clearEvents').addEventListener('click',async()=>{if(!confirm('Clear the in-memory Aster event history? This cannot be undone.'))return;try{const result=await api('/api/events/clear',{method:'POST',body:JSON.stringify({})});await refresh();notice('Cleared '+result.cleared+' event records.');}catch(e){notice(e.message);}});
$('loadMessages').addEventListener('click',loadMessages);$('loadLogs').addEventListener('click',loadLogs);
$('diagnostics').addEventListener('click',async()=>{const button=$('diagnostics');button.disabled=true;try{const report=await api('/api/diagnostics');const blob=new Blob([JSON.stringify(report,null,2)+'\\n'],{type:'application/json'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='aster-diagnostics-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);notice('Diagnostics exported. The report excludes message content, Discord IDs and credentials.');}catch(e){notice(e.message);}finally{button.disabled=false;}});
document.querySelectorAll('.tab').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));b.classList.add('active');filter=b.dataset.filter;renderActivity();}));
$('channel').addEventListener('change',()=>{selectedReply=null;$('send').textContent='Send message';$('sendStatus').textContent='';});
$('send').addEventListener('click',async()=>{const channelId=$('channel').value,content=$('message').value.trim();if(!channelId||(!content&&!$('embedTitle').value.trim()&&!$('embedDescription').value.trim()&&!$('mediaUrl').value.trim()&&!$('stickerIds').value.trim())){notice('Choose a channel and add message text, an embed, media or a sticker.');return;}const button=$('send');button.disabled=true;try{const payload={channelId,content,mediaUrl:$('mediaUrl').value.trim(),stickerIds:$('stickerIds').value.split(',').map(x=>x.trim()).filter(Boolean)};const title=$('embedTitle').value.trim(),description=$('embedDescription').value.trim();if(title||description)payload.embed={title,description};const path=selectedReply?'/api/reply':'/api/send';if(selectedReply)payload.messageId=selectedReply;await api(path,{method:'POST',body:JSON.stringify(payload)});$('message').value='';$('mediaUrl').value='';$('embedTitle').value='';$('embedDescription').value='';$('stickerIds').value='';$('sendStatus').textContent=selectedReply?'Reply sent.':'Message sent.';selectedReply=null;button.textContent='Send message';await refresh();if($('browseChannel').value===channelId)await loadMessages();}catch(e){notice(e.message);}finally{button.disabled=false;}});
document.querySelectorAll('[data-access]').forEach(b=>b.addEventListener('click',async()=>{const ownerId=$('ownerId').value.trim(),id=$('accessId').value.trim();if(!ownerId||!id){notice('Enter your owner Discord ID and the target Discord ID.');return;}b.disabled=true;try{await api('/api/admin/access',{method:'POST',body:JSON.stringify({ownerId,id,action:b.dataset.access})});$('accessId').value='';notice('Access settings saved.');await refresh();}catch(e){notice(e.message);}finally{b.disabled=false;}}));
$('message').addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter')$('send').click();});
$('checkHealth').addEventListener('click',loadHealth);
$('refreshMemory').addEventListener('click',loadMemoryStatus);
$('verifyMemory').addEventListener('click',()=>runMemoryMaintenance('verify'));
$('optimizeMemory').addEventListener('click',()=>runMemoryMaintenance('optimize'));
$('saveNotificationSettings').addEventListener('click',saveNotificationSettings);
loadNotificationSettings();
loadHealth();
loadMemoryStatus();
refresh();

if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js').catch(()=>{});}

async function inspectServer(){const id=$('serverInspect').value;if(!id){notice('Choose a server first.');return;}try{const g=await api('/api/server?guildId='+encodeURIComponent(id));const roles=g.roles.map(r=>'<div class="item"><strong>'+esc(r.name)+'</strong> · '+esc(r.id)+'<p class="muted">Position '+r.position+' · '+(r.managed?'Managed':'Normal')+' · '+esc(r.permissionNames.join(', '))+'</p></div>').join('');const categories=new Map(g.channels.filter(c=>c.type===4).map(c=>[c.id,c.name]));const channels=g.channels.filter(c=>c.type!==4).sort((a,b)=>a.position-b.position).map(c=>{const parent=categories.get(c.parentId)||'No category';const overwrites=(c.overwrites||[]).map(o=>'<div class="item"><strong>'+(o.type===0?'Role':'Member')+' overwrite</strong> · '+esc(o.id)+'<p class="muted">Allowed: '+esc((o.allowNames||[]).join(', ')||'None')+'</p><p class="muted">Denied: '+esc((o.denyNames||[]).join(', ')||'None')+'</p><small>Allow bits: '+esc(o.allow)+' · Deny bits: '+esc(o.deny)+'</small></div>').join('');return '<div class="item"><strong>#'+esc(c.name)+'</strong> · '+esc(c.id)+'<p class="muted">Category: '+esc(parent)+' · Type '+c.type+' · Position '+c.position+'</p><p class="muted">Effective bot permissions: '+esc(c.permissions.join(', ')||'None')+'</p><details><summary>Permission overwrites ('+(c.overwrites||[]).length+')</summary>'+(overwrites||'<p class="muted">No explicit overwrites.</p>')+'</details></div>';}).join('');$('serverDetails').innerHTML='<div class="item">'+(g.icon?'<img src="'+esc(g.icon)+'" alt="" style="width:72px;height:72px;border-radius:18px;object-fit:cover">':'')+(g.banner?'<img src="'+esc(g.banner)+'" alt="Server banner" style="display:block;width:100%;max-height:180px;object-fit:cover;border-radius:12px;margin-top:10px">':'')+'<h3>'+esc(g.name)+'</h3><p>'+esc(g.description||'No server description is set or exposed.')+'</p><p class="muted">Server ID: '+esc(g.id)+' · Owner: '+esc(g.ownerTag||g.ownerId)+' · Members: '+esc(g.memberCount)+'</p><p class="muted">Verification: '+esc(g.verificationLevel)+' · Boost tier: '+esc(g.premiumTier)+' · Locale: '+esc(g.preferredLocale)+'</p><p>Bot effective server permissions: '+esc(g.botPermissions.join(', '))+'</p></div><h3>Roles ('+g.roles.length+')</h3>'+roles+'<h3>Channels ('+g.channels.filter(c=>c.type!==4).length+')</h3>'+channels;}catch(e){notice(e.message);}}
async function inspectMember(){const guildId=$('memberServer').value,userId=$('memberId').value.trim();if(!guildId||!userId){notice('Choose a server and enter a Discord user ID.');return;}try{const u=await api('/api/member?guildId='+encodeURIComponent(guildId)+'&userId='+encodeURIComponent(userId));$('memberDetails').innerHTML='<div class="item">'+(u.avatar?'<img src="'+esc(u.avatar)+'" alt="Profile picture" style="width:88px;height:88px;border-radius:50%;object-fit:cover">':'')+(u.banner?'<img src="'+esc(u.banner)+'" alt="Profile banner" style="display:block;width:100%;max-height:160px;object-fit:cover;border-radius:12px;margin-top:10px">':'')+'<h3>'+esc(u.globalName||u.displayName||u.username)+'</h3><p>@'+esc(u.username)+' · '+esc(u.tag)+'</p><p>Nickname: '+esc(u.nickname||'None')+'</p><p>User ID: <code>'+esc(u.id)+'</code></p><p class="muted">Created: '+esc(u.createdAt||'Unknown')+' · Joined: '+esc(u.joinedAt||'Unknown')+'</p><p>Bot account: '+(u.bot?'Yes':'No')+' · Server boost: '+esc(u.premiumSince||'No')+'</p><p>Roles: '+esc(u.roles.map(r=>r.name+' ('+r.id+')').join(', ')||'None')+'</p><p>Effective permissions: '+esc(u.permissions.join(', '))+'</p><p>About Me: '+esc(u.bioAvailability)+'</p></div>';}catch(e){notice(e.message);}}
$('loadServer').addEventListener('click',inspectServer);$('loadMember').addEventListener('click',inspectMember);
$('createThread').addEventListener('click',async()=>{const channelId=$('threadParent').value,name=$('threadName').value.trim(),content=$('threadContent').value.trim();if(!channelId||!name||!content){notice('Choose a parent channel and enter a title and starter message.');return;}const c=state.channels.find(x=>x.id===channelId);const endpoint=c&&c.type===15?'/api/forum/post':'/api/thread/create';const b=$('createThread');b.disabled=true;try{const out=await api(endpoint,{method:'POST',body:JSON.stringify({channelId,name,content,autoArchiveDuration:Number($('archiveDuration').value)})});$('threadStatus').textContent='Created: '+out.name+' · '+out.threadId;$('manageThreadId').value=out.threadId;$('threadName').value='';$('threadContent').value='';notice(c&&c.type===15?'Forum post created.':'Thread created.');}catch(e){notice(e.message);}finally{b.disabled=false;}});
document.querySelectorAll('[data-thread-action]').forEach(b=>b.addEventListener('click',async()=>{const threadId=$('manageThreadId').value.trim();if(!threadId){notice('Enter a thread ID.');return;}try{await api('/api/thread/manage',{method:'POST',body:JSON.stringify({threadId,action:b.dataset.threadAction,name:$('manageThreadName').value.trim()})});notice('Thread '+b.dataset.threadAction+' complete.');}catch(e){notice(e.message);}}));

$('loadThreads').addEventListener('click',async()=>{const channelId=$('threadParent').value;if(!channelId){notice('Choose a forum or text-channel parent first.');return;}try{const data=await api('/api/threads?channelId='+encodeURIComponent(channelId));$('threadList').innerHTML=data.threads.length?data.threads.map(t=>'<div class="item"><strong>'+esc(t.name)+'</strong><p class="muted">Thread ID: '+esc(t.id)+' · '+(t.archived?'Archived':'Active')+' · '+(t.locked?'Locked':'Open')+'</p><div class="actions"><button class="btn secondary" data-open-thread="'+esc(t.id)+'">Browse / reply</button><button class="btn secondary" data-manage-thread="'+esc(t.id)+'">Manage</button></div></div>').join(''):'<div class="empty">No active threads found.</div>';}catch(e){notice(e.message);}});
$('threadList').addEventListener('click',e=>{const open=e.target.closest('[data-open-thread]'),manage=e.target.closest('[data-manage-thread]');if(open){const id=open.dataset.openThread;const label=open.closest('.item')?.querySelector('strong')?.textContent||'thread';for(const selectId of ['browseChannel','channel']){const sel=$(selectId);if(![...sel.options].some(o=>o.value===id))sel.add(new Option('↳ '+label+' · thread',id));sel.value=id;}$('manageThreadId').value=id;loadMessages();$('sendStatus').textContent='Thread selected as destination';$('message').focus();}if(manage)$('manageThreadId').value=manage.dataset.manageThread;});


/* Aster 1.2.1: private Companion chat, routed through the authenticated local dashboard. */
async function loadAgentChat(){
  try{
    const [status,history]=await Promise.all([api('/api/agent/status'),api('/api/agent/history')]);
    const runtime=status.runtime||{};
    $('agentChatState').textContent=runtime.modelCallsEnabled?'Provider active':'Provider not configured';
    $('agentChatStatus').textContent=runtime.modelCallsEnabled?'Model calls are owner-enabled.':'No external model calls are enabled.';
    renderAgentChat(history.messages||[]);
  }catch(error){
    $('agentChatState').textContent='Unavailable';
    $('agentChatStatus').textContent=error.message;
  }
}
function renderAgentChat(messages){
  const log=$('agentChatLog');
  if(!log)return;
  const content=messages.map(item=>'<div class="agent-chat-message '+(item.role==='assistant'?'assistant':'user')+'"><span class="agent-chat-role">'+(item.role==='assistant'?'ASTER':'YOU')+'</span><p>'+esc(item.content)+'</p></div>').join('');
  log.innerHTML=content||'<div class="empty">Start a private conversation with Aster.</div>';
  log.scrollTop=log.scrollHeight;
}
if($('agentChatForm')){
  loadAgentChat();
  $('agentChatForm').addEventListener('submit',async event=>{
    event.preventDefault();
    const input=$('agentChatInput'),message=input.value.trim();
    if(!message)return;
    const send=$('agentChatSend');send.disabled=true;
    $('agentChatStatus').textContent='Sending to Aster locally…';
    try{
      const result=await api('/api/agent/chat',{method:'POST',body:JSON.stringify({message})});
      input.value='';
      await loadAgentChat();
      if(result.reply){
        const log=$('agentChatLog');
        log.insertAdjacentHTML('beforeend','<div class="agent-chat-message assistant"><span class="agent-chat-role">ASTER</span><p>'+esc(result.reply)+'</p></div>');
        log.scrollTop=log.scrollHeight;
      }else{
        const log=$('agentChatLog');
        log.insertAdjacentHTML('beforeend','<div class="agent-chat-system">'+esc(result.message||'Aster received your message.')+'</div>');
        log.scrollTop=log.scrollHeight;
      }
      $('agentChatStatus').textContent=result.context?'Context prepared · '+result.context.memoryRecords+' Memory records · '+result.context.historyMessages+' archive matches':'Message received';
    }catch(error){$('agentChatStatus').textContent=error.message;}
    finally{send.disabled=false;input.focus();}
  });
  $('agentChatClear').addEventListener('click',async()=>{
    try{await api('/api/agent/clear',{method:'POST',body:'{}'});await loadAgentChat();$('agentChatStatus').textContent='Temporary chat cleared.';}
    catch(error){$('agentChatStatus').textContent=error.message;}
  });
}

/* Aster 1.2.4: persistent owner-controlled identity settings. */
async function loadIdentityControls(){
  try{
    const result=await api('/api/identity/status');
    const identity=result.identity||{};
    if($('identityMode'))$('identityMode').value=identity.mode||'balanced';
    if($('identityModeState'))$('identityModeState').textContent=(identity.mode||'balanced')+' · '+(identity.persistent?'saved locally':'session only');
    if($('identityModeStatus'))$('identityModeStatus').textContent='Owner-only · '+(identity.serverProfiles||0)+' server profile(s) saved on this device.';
  }catch(error){
    if($('identityModeState'))$('identityModeState').textContent='Unavailable';
    if($('identityModeStatus'))$('identityModeStatus').textContent=error.message;
  }
}
async function loadIdentityServerProfile(){
  const guildId=$('identityServer')?.value;
  if(!guildId)return;
  try{
    const result=await api('/api/identity/server-profile?guildId='+encodeURIComponent(guildId));
    $('identityPurpose').value=result.profile?.purpose||'';
    $('identityStyle').value=result.profile?.style||'';
    $('identityProfileStatus').textContent=result.profile?'Loaded profile for '+guildId+'.':'No profile saved for this server yet.';
  }catch(error){$('identityProfileStatus').textContent=error.message;}
}
if($('identityMode')){
  loadIdentityControls();
  $('saveIdentityMode').addEventListener('click',async()=>{
    const button=$('saveIdentityMode');button.disabled=true;$('identityModeStatus').textContent='Saving…';
    try{
      const result=await api('/api/identity/mode',{method:'POST',body:JSON.stringify({mode:$('identityMode').value})});
      $('identityModeState').textContent=result.identity.mode+' · saved locally';
      $('identityModeStatus').textContent='Activity mode saved. It will remain active after restart.';
    }catch(error){$('identityModeStatus').textContent='Save failed: '+error.message;}
    finally{button.disabled=false;}
  });
  $('identityServer').addEventListener('change',loadIdentityServerProfile);
  $('saveIdentityProfile').addEventListener('click',async()=>{
    const guildId=$('identityServer').value;if(!guildId){$('identityProfileStatus').textContent='Choose an allowlisted server first.';return;}
    const button=$('saveIdentityProfile');button.disabled=true;$('identityProfileStatus').textContent='Saving…';
    try{
      const result=await api('/api/identity/server-profile',{method:'POST',body:JSON.stringify({guildId,profile:{purpose:$('identityPurpose').value,style:$('identityStyle').value}})});
      $('identityProfileStatus').textContent='Server profile saved for '+result.guildId+'.';
      await loadIdentityControls();
    }catch(error){$('identityProfileStatus').textContent='Save failed: '+error.message;}
    finally{button.disabled=false;}
  });
  $('clearIdentityProfile').addEventListener('click',async()=>{
    const guildId=$('identityServer').value;if(!guildId){$('identityProfileStatus').textContent='Choose a server first.';return;}
    if(!confirm('Clear Aster’s saved identity profile for this server?'))return;
    const button=$('clearIdentityProfile');button.disabled=true;
    try{
      const result=await api('/api/identity/server-profile/clear',{method:'POST',body:JSON.stringify({guildId})});
      $('identityPurpose').value='';$('identityStyle').value='';
      $('identityProfileStatus').textContent=result.cleared?'Server profile cleared.':'No saved profile existed.';
      await loadIdentityControls();
    }catch(error){$('identityProfileStatus').textContent='Clear failed: '+error.message;}
    finally{button.disabled=false;}
  });
}

/* Aster 1.1.2: compact, task-oriented dashboard navigation. */
(function installAsterNavigation(){
  const layout=document.querySelector('.layout');
  if(!layout||document.getElementById('asterNavigation'))return;
  const mainPanels=[...layout.querySelectorAll('main > .panel')];
  const sidePanels=[...layout.querySelectorAll('aside > .panel')];
  const groups={
    overview:[mainPanels[0],sidePanels[0],sidePanels[1]],
    discord:[mainPanels[1],mainPanels[2],mainPanels[3],mainPanels[4],mainPanels[5]],
    access:[mainPanels[6]],
    system:[sidePanels[2],sidePanels[3],sidePanels[4],sidePanels[5],sidePanels[6]]
  };
  const labels={
    overview:['Overview','Live activity and server status'],
    discord:['Discord','Browse, inspect and manage Discord spaces'],
    access:['Access','Owner controls and allowlists'],
    system:['System','Health, notifications and runtime diagnostics']
  };
  const icons={
    overview:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 12 12 3l9 9M5 10v10h14V10M9 20v-6h6v6"/></svg>',
    discord:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M7 7.5c3.3-2 6.7-2 10 0l2 9c-2 1.5-3.7 2-5 2l-.8-1.5M7 7.5l-2 9c2 1.5 3.7 2 5 2l.8-1.5M8.5 13h.01M15.5 13h.01M9 16c2 1 4 1 6 0"/></svg>',
    access:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 3 20 6v5c0 5-3.4 8.2-8 10-4.6-1.8-8-5-8-10V6l8-3Z"/><path d="m9 12 2 2 4-4"/></svg>',
    system:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1"/><circle cx="12" cy="12" r="5"/></svg>'
  };
  const allPanels=[...mainPanels,...sidePanels];
  const kindByPanel=new Map([
    [mainPanels[0],'activity'],[mainPanels[6],'access'],
    [sidePanels[0],'servers'],[sidePanels[1],'channels']
  ]);
  allPanels.forEach((panel,index)=>{
    if(!panel)return;
    panel.dataset.view=Object.keys(groups).find(key=>groups[key].includes(panel))||'system';
    panel.dataset.panelKind=kindByPanel.get(panel)||'standard';
  });
  const nav=document.createElement('nav');
  nav.id='asterNavigation';
  nav.className='aster-navigation';
  nav.setAttribute('aria-label','Aster dashboard sections');
  nav.innerHTML='<span class="aster-navigation-label">ASTER / CONSOLE</span>'+Object.entries(labels).map(([key,value])=>
    '<button type="button" class="aster-nav-button" data-aster-view="'+key+'" aria-pressed="false">'+icons[key]+'<span>'+value[0]+'</span></button>'
  ).join('');
  const heading=document.createElement('div');
  heading.className='aster-view-heading';
  heading.setAttribute('aria-live','polite');
  heading.innerHTML='<strong>Overview</strong><span>'+labels.overview[1]+'</span>';
  layout.parentNode.insertBefore(nav,layout);
  layout.parentNode.insertBefore(heading,layout);
  function activate(key){
    if(!groups[key])return;
    allPanels.forEach(panel=>{if(panel)panel.hidden=panel.dataset.view!==key;});
    nav.querySelectorAll('[data-aster-view]').forEach(button=>{
      const active=button.dataset.asterView===key;
      button.setAttribute('aria-pressed',String(active));
    });
    heading.innerHTML='<strong>'+labels[key][0]+'</strong><span>'+labels[key][1]+'</span>';
    document.body.dataset.asterView=key;
  }
  nav.addEventListener('click',event=>{
    const button=event.target.closest('[data-aster-view]');
    if(button)activate(button.dataset.asterView);
  });
  nav.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
    const buttons=[...nav.querySelectorAll('[data-aster-view]')];
    const current=buttons.findIndex(button=>button.getAttribute('aria-pressed')==='true');
    const next=(current+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
    event.preventDefault();buttons[next].focus();activate(buttons[next].dataset.asterView);
  });
  activate('overview');
})();
