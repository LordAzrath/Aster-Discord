'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function startDashboard({ client, config, getActivity }) {
  const token = crypto.randomBytes(32).toString('hex');
  const port = Number(process.env.ASTER_DASHBOARD_PORT || 8787);
  const htmlPath = path.join(__dirname, '..', 'public', 'dashboard.html');

  function sendJson(res, status, data) {
    res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(JSON.stringify(data));
  }
  function authorised(req) {
    return (req.headers.authorization || '') === 'Bearer ' + token;
  }
  function readBody(req) {
    return new Promise((resolve, reject) => {
      let body = '';
      req.on('data', chunk => {
        body += chunk;
        if (body.length > 12000) { reject(new Error('Request body too large')); req.destroy(); }
      });
      req.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch { reject(new Error('Invalid JSON')); } });
      req.on('error', reject);
    });
  }
  async function snapshot() {
    const servers = [], channels = [];
    for (const guild of client.guilds.cache.values()) {
      const allowed = config.allowedGuildIds.includes(guild.id);
      servers.push({id:guild.id,name:guild.name,allowed});
      if (!allowed) continue;
      try {
        const fetched = await guild.channels.fetch();
        for (const channel of fetched.values()) {
          if (!channel || channel.isThread() || !channel.isTextBased() || !channel.isSendable()) continue;
          channels.push({id:channel.id,name:channel.name || 'channel',guildId:guild.id,guildName:guild.name});
        }
      } catch {}
    }
    return {
      status:client.isReady()?'online':'offline',
      username:client.user?.tag || null,
      userId:client.user?.id || null,
      latency:client.isReady()?client.ws.ping:null,
      provider:config.aiProvider,
      aiEnabled:false,
      memoryEnabled:false,
      servers,channels,activity:getActivity()
    };
  }

  const server = http.createServer(async (req,res) => {
    const url = new URL(req.url,'http://127.0.0.1');
    if (req.method==='GET' && url.pathname==='/manifest.webmanifest') {
      res.writeHead(200, {'Content-Type':'application/manifest+json; charset=utf-8','Cache-Control':'no-cache'});
      res.end(fs.readFileSync(path.join(__dirname, '..', 'public', 'manifest.webmanifest'), 'utf8'));
      return;
    }
    if (req.method==='GET' && url.pathname==='/') {
      try {
        const html=fs.readFileSync(htmlPath,'utf8').replace('__ASTER_DASHBOARD_TOKEN__',token);
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',"Content-Security-Policy":"default-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'"});
        res.end(html);
      } catch { sendJson(res,500,{error:'Dashboard files could not be loaded.'}); }
      return;
    }
    if (!url.pathname.startsWith('/api/')) { sendJson(res,404,{error:'Not found'}); return; }
    if (!authorised(req)) { sendJson(res,401,{error:'Dashboard session expired. Reopen the dashboard from Termux.'}); return; }
    if (req.method==='GET' && url.pathname==='/api/state') {
      try { sendJson(res,200,await snapshot()); } catch { sendJson(res,500,{error:'Could not read Aster status.'}); }
      return;
    }
    if (req.method==='POST' && (url.pathname==='/api/send' || url.pathname==='/api/reply')) {
      try {
        const body=await readBody(req);
        const channelId=String(body.channelId || ''), content=String(body.content || '').trim(), messageId=String(body.messageId || '');
        if (!channelId || !content) return sendJson(res,400,{error:'Choose a channel and enter a message.'});
        if (content.length>2000) return sendJson(res,400,{error:'Discord messages must be 2,000 characters or fewer.'});
        if (!client.isReady()) return sendJson(res,503,{error:'Aster is not connected to Discord.'});
        const channel=await client.channels.fetch(channelId);
        if (!channel || !channel.isTextBased() || !channel.isSendable() || !channel.guildId || !config.allowedGuildIds.includes(channel.guildId)) {
          return sendJson(res,403,{error:'Sending is blocked for this channel.'});
        }
        let sent;
        if (url.pathname==='/api/reply') {
          if (!messageId || !channel.messages) return sendJson(res,400,{error:'Select a message to reply to.'});
          const target=await channel.messages.fetch(messageId);
          sent=await channel.send({content,reply:{messageReference:target.id},allowedMentions:{repliedUser:false}});
        } else {
          sent=await channel.send({content,allowedMentions:{parse:[]}});
        }
        sendJson(res,200,{ok:true,messageId:sent.id});
      } catch(error) { sendJson(res,400,{error:error.message || 'Message could not be sent.'}); }
      return;
    }
    sendJson(res,404,{error:'Not found'});
  });
  server.on('error',error=>console.error('Aster dashboard server error:',error.message));
  server.listen(port,'127.0.0.1',()=>{
    console.log('Aster Dashboard ready at http://127.0.0.1:'+port);
    console.log('Dashboard is private to this phone (localhost only).');
  });
  return {
    url:'http://127.0.0.1:'+port,
    open() {
      const {spawn}=require('node:child_process');
      const opener=spawn('termux-open-url',['http://127.0.0.1:'+port],{stdio:'ignore'});
      opener.on('error',()=>console.log('Open this address in your phone browser: http://127.0.0.1:'+port));
    },
    close(){server.close();}
  };
}
module.exports={startDashboard};
