'use strict';

const fs = require('node:fs');
const path = require('node:path');

function normaliseModelInfo(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const output = {};
  for (const key of ['provider', 'model', 'modelLabel', 'requestedModel', 'agentRole', 'source']) {
    if (typeof value[key] === 'string' && value[key].trim()) output[key] = value[key].trim().slice(0, 160);
  }
  for (const key of ['providerVerified', 'modelVerified', 'fallbackUsed']) {
    if (typeof value[key] === 'boolean') output[key] = value[key];
  }
  return Object.keys(output).length ? output : null;
}

function createAgentConversationStore({
  maxMessages = 1000, maxSessions = 100, ttlMs = 0,
  storagePath = null, now = () => Date.now()
} = {}) {
  const messagesPerSession = Math.max(2, Math.min(1000, Number(maxMessages) || 1000));
  const sessionLimit = Math.max(1, Math.min(500, Number(maxSessions) || 100));
  const lifetime = Number(ttlMs) > 0 ? Math.max(60000, Math.min(365 * 24 * 60 * 60 * 1000, Number(ttlMs))) : 0;
  const filePath = storagePath ? path.resolve(storagePath) : null;
  const sessions = new Map();

  function scope(input = {}) {
    const userId = String(input.userId || '');
    const guildId = input.guildId == null || input.guildId === '' ? null : String(input.guildId);
    const channelId = String(input.channelId || 'companion');
    if (!/^\d{17,20}$/.test(userId)) throw new Error('A valid user ID is required for an agent conversation.');
    if (guildId && !/^\d{17,20}$/.test(guildId)) throw new Error('A valid guild ID is required for a server conversation.');
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(channelId)) throw new Error('Invalid conversation session ID.');
    return { userId, guildId, channelId, key: [guildId || 'direct', channelId, userId].join(':') };
  }

  function persist() {
    if (!filePath) return;
    const directory = path.dirname(filePath);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(directory, 0o700); } catch {}
    const payload = JSON.stringify({ version: 1, savedAt: new Date(now()).toISOString(), sessions: [...sessions.values()] });
    const temporary = filePath + '.tmp-' + process.pid;
    fs.writeFileSync(temporary, payload, { encoding: 'utf8', mode: 0o600 });
    try { fs.chmodSync(temporary, 0o600); } catch {}
    fs.renameSync(temporary, filePath);
    try { fs.chmodSync(filePath, 0o600); } catch {}
  }

  function load() {
    if (!filePath || !fs.existsSync(filePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (parsed?.version !== 1 || !Array.isArray(parsed.sessions)) throw new Error('Unsupported conversation archive format.');
      for (const raw of parsed.sessions.slice(-sessionLimit)) {
        try {
          const target = scope(raw);
          const messages = (Array.isArray(raw.messages) ? raw.messages : []).slice(-messagesPerSession)
            .filter(item => item && ['user', 'assistant'].includes(item.role) && typeof item.content === 'string' && item.content.trim())
            .map(item => ({
              role: item.role,
              content: item.content.replace(/\u0000/g, '').slice(0, 48000),
              messageId: item.messageId ? String(item.messageId).slice(0, 80) : null,
              deliveryStatus: item.deliveryStatus === 'pending' ? 'interrupted' : ['sent', 'failed', 'interrupted'].includes(item.deliveryStatus) ? item.deliveryStatus : 'sent',
              createdAt: item.createdAt ? new Date(item.createdAt).toISOString() : new Date(now()).toISOString(),
              source: String(item.source || 'companion').slice(0, 40),
              modelInfo: normaliseModelInfo(item.modelInfo)
            }));
          if (!messages.length) continue;
          const updatedAt = Number(raw.updatedAt) || now();
          sessions.set(target.key, {
            ...target, messages, title: typeof raw.title === 'string' ? raw.title.trim().slice(0,100) : '',
            parentSessionId: typeof raw.parentSessionId === 'string' ? raw.parentSessionId.slice(0,80) : null,
            createdAt: Number(raw.createdAt) || updatedAt, updatedAt, expiresAt: lifetime ? updatedAt + lifetime : null
          });
        } catch {}
      }
      expire();
    } catch (error) {
      process.emitWarning('Aster could not load its private Companion conversation archive: ' + String(error?.message || error));
    }
  }

  function expire() {
    if (!lifetime) return;
    const current = now();
    let changed = false;
    for (const [key, session] of sessions) {
      if (session.expiresAt && session.expiresAt <= current) {
        sessions.delete(key);
        changed = true;
      }
    }
    if (changed) persist();
  }

  function append(input = {}) {
    expire();
    const target = scope(input);
    const role = String(input.role || 'user');
    if (!['user', 'assistant'].includes(role)) throw new Error('Conversation role must be user or assistant.');
    const content = String(input.content || '').replace(/\u0000/g, '').slice(0, 48000);
    if (!content.trim()) throw new Error('Conversation message cannot be empty.');
    const messageId = input.messageId ? String(input.messageId).slice(0, 80) : null;
    let session = sessions.get(target.key);
    if (!session) {
      if (sessions.size >= sessionLimit) {
        const oldest = [...sessions.entries()].sort((a, b) => a[1].updatedAt - b[1].updatedAt)[0];
        if (oldest) sessions.delete(oldest[0]);
      }
      session = { ...target, messages: [], title: '', parentSessionId: null, createdAt: now(), updatedAt: now(), expiresAt: lifetime ? now() + lifetime : null };
      sessions.set(target.key, session);
    }
    if (messageId && session.messages.some(item => item.messageId === messageId)) return get(input);
    session.messages.push({
      role, content, messageId,
      deliveryStatus: ['pending', 'sent', 'failed', 'interrupted'].includes(input.deliveryStatus) ? input.deliveryStatus : 'sent',
      createdAt: input.createdAt ? new Date(input.createdAt).toISOString() : new Date(now()).toISOString(),
      source: String(input.source || 'companion').slice(0, 40),
      modelInfo: normaliseModelInfo(input.modelInfo)
    });
    if (session.messages.length > messagesPerSession) session.messages.splice(0, session.messages.length - messagesPerSession);
    if (!session.title && role === 'user') session.title = content.slice(0,100);
    session.updatedAt = now(); session.expiresAt = lifetime ? now() + lifetime : null;
    persist(); return get(input);
  }

  function get(input = {}) {
    expire();
    const target = scope(input);
    const session = sessions.get(target.key);
    return session ? session.messages.map(item => ({ ...item, guildId: session.guildId, channelId: session.channelId })) : [];
  }

  function getSession(input = {}) {
    const target = scope(input);
    const session = sessions.get(target.key);
    if (!session) return null;
    return {
      sessionId: session.channelId,
      guildId: session.guildId,
      createdAt: new Date(session.createdAt).toISOString(),
      updatedAt: new Date(session.updatedAt).toISOString(),
      messageCount: session.messages.length,
      title: session.title || (session.messages.find(item => item.role === 'user')?.content || 'New conversation').slice(0,100),
      parentSessionId: session.parentSessionId || null, messages: get(input)
    };
  }

  function listSessions(input = {}) {
    expire();
    const userId = String(input.userId || '');
    const guildId = input.guildId == null || input.guildId === '' ? null : String(input.guildId);
    if (!/^\d{17,20}$/.test(userId)) throw new Error('A valid user ID is required to list agent conversations.');
    return [...sessions.values()]
      .filter(session => session.userId === userId && session.guildId === guildId)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(session => ({
        sessionId: session.channelId,
        guildId: session.guildId,
        createdAt: new Date(session.createdAt).toISOString(),
        updatedAt: new Date(session.updatedAt).toISOString(),
        messageCount: session.messages.length,
        title: session.title || (session.messages.find(item => item.role === 'user')?.content || 'New conversation').slice(0,100),
        parentSessionId: session.parentSessionId || null, preview: (session.messages.at(-1)?.content || '').slice(0, 160),
        lastRole: session.messages.at(-1)?.role || null
      }));
  }

  function setMessageStatus(input = {}, messageId, deliveryStatus) {
    const target = scope(input);
    const id = String(messageId || '');
    const status = String(deliveryStatus || '');
    if (!id || !['pending', 'sent', 'failed', 'interrupted'].includes(status)) throw new Error('A valid message ID and delivery status are required.');
    const session = sessions.get(target.key);
    if (!session) return false;
    const message = session.messages.find(item => item.messageId === id);
    if (!message) return false;
    message.deliveryStatus = status;
    session.updatedAt = now();
    session.expiresAt = lifetime ? now() + lifetime : null;
    persist();
    return true;
  }

  function rename(input = {}, title) {
    const target=scope(input), session=sessions.get(target.key);
    if(!session)throw new Error('Conversation not found.');
    const value=String(title||'').replace(/\u0000/g,'').trim().replace(/\s+/g,' ').slice(0,100);
    if(!value)throw new Error('A conversation title is required.');
    session.title=value;session.updatedAt=now();session.expiresAt=lifetime?now()+lifetime:null;persist();return getSession(input);
  }
  function fork(input = {}, newSessionId, title = '') {
    const source=scope(input), original=sessions.get(source.key);
    if(!original)throw new Error('Conversation not found.');
    const target=scope({userId:source.userId,guildId:source.guildId,channelId:newSessionId});
    if(sessions.has(target.key))throw new Error('The destination conversation already exists.');
    const timestamp=now();
    sessions.set(target.key,{...target,title:String(title||'').trim().slice(0,100)||('Continuation: '+(original.title||'New conversation')).slice(0,100),
      parentSessionId:source.channelId,messages:original.messages.map(item=>({...item,deliveryStatus:item.deliveryStatus==='pending'?'interrupted':item.deliveryStatus})),
      createdAt:timestamp,updatedAt:timestamp,expiresAt:lifetime?timestamp+lifetime:null});
    persist();return getSession(target);
  }

  function clear(input = {}) {
    const target = scope(input);
    const removed = sessions.delete(target.key);
    if (removed) persist();
    return removed;
  }

  function getStatus() {
    expire();
    return {
      sessions: sessions.size, maxSessions: sessionLimit, messagesPerSession,
      ttlMs: lifetime, persistence: filePath ? 'local private file; retained across Aster restarts' : 'session-only'
    };
  }

  load();
  return Object.freeze({ append, get, getSession, listSessions, setMessageStatus, rename, fork, clear, getStatus });
}

module.exports = { createAgentConversationStore };
