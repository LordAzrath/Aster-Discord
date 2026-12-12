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
  maxMessages = 1000, maxSessions = 1000, ttlMs = 0,
  storagePath = null, now = () => Date.now()
} = {}) {
  const messagesPerSession = Math.max(2, Math.min(1000, Number(maxMessages) || 1000));
  const sessionLimit = Math.max(1, Math.min(5000, Number(maxSessions) || 1000));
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

  const backupPath = filePath ? filePath + '.bak' : null;
  let recoveredFromBackup = false;

  function syncFileBestEffort(fd) {
    try { fs.fsyncSync(fd); }
    catch (error) {
      // Some Windows filesystems/handles reject FlushFileBuffers with EPERM.
      // Keep atomic rename + the recovery copy there; propagate real I/O errors.
      if (!['EPERM', 'EINVAL', 'ENOTSUP', 'EBADF'].includes(error?.code)) throw error;
    }
  }

  function persist() {
    if (!filePath) return;
    const directory = path.dirname(filePath);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(directory, 0o700); } catch {}
    const payload = JSON.stringify({ version: 1, savedAt: new Date(now()).toISOString(), sessions: [...sessions.values()] });
    const temporary = filePath + '.tmp-' + process.pid;
    const backupTemporary = backupPath + '.tmp-' + process.pid;
    let fd;
    try {
      fd = fs.openSync(temporary, 'w', 0o600);
      fs.writeFileSync(fd, payload, 'utf8');
      syncFileBestEffort(fd);
    } finally { if (fd !== undefined) fs.closeSync(fd); }
    try { fs.chmodSync(temporary, 0o600); } catch {}
    if (fs.existsSync(filePath)) {
      fs.copyFileSync(filePath, backupTemporary);
      try { fs.chmodSync(backupTemporary, 0o600); } catch {}
      const backupFd = fs.openSync(backupTemporary, 'r');
      try { syncFileBestEffort(backupFd); } finally { fs.closeSync(backupFd); }
      fs.renameSync(backupTemporary, backupPath);
    }
    fs.renameSync(temporary, filePath);
    try { fs.chmodSync(filePath, 0o600); } catch {}
    // Ensure even a brand-new archive has a recovery copy after its first save.
    if (!fs.existsSync(backupPath)) {
      fs.copyFileSync(filePath, backupTemporary);
      try { fs.chmodSync(backupTemporary, 0o600); } catch {}
      const backupFd = fs.openSync(backupTemporary, 'r');
      try { syncFileBestEffort(backupFd); } finally { fs.closeSync(backupFd); }
      fs.renameSync(backupTemporary, backupPath);
    }
    try {
      const directoryFd = fs.openSync(directory, 'r');
      try { fs.fsyncSync(directoryFd); } finally { fs.closeSync(directoryFd); }
    } catch {}
  }

  function readArchive(source) {
    const parsed = JSON.parse(fs.readFileSync(source, 'utf8'));
    if (parsed?.version !== 1 || !Array.isArray(parsed.sessions)) throw new Error('Unsupported conversation archive format.');
    if (parsed.sessions.length > sessionLimit) throw new Error('Conversation archive contains more sessions than the configured safe limit; no sessions were discarded.');
    const loaded = new Map();
    for (const raw of parsed.sessions) {
      const target = scope(raw);
      const messages = (Array.isArray(raw.messages) ? raw.messages : []).slice(-messagesPerSession)
        .filter(item => item && ['user', 'assistant'].includes(item.role) && typeof item.content === 'string' && item.content.trim())
        .map(item => {
          const created = item.createdAt ? new Date(item.createdAt) : new Date(now());
          return {
            role: item.role, content: item.content.replace(/\u0000/g, '').slice(0, 48000),
            messageId: item.messageId ? String(item.messageId).slice(0, 80) : null,
            deliveryStatus: item.deliveryStatus === 'pending' ? 'interrupted' : ['sent', 'failed', 'interrupted'].includes(item.deliveryStatus) ? item.deliveryStatus : 'sent',
            createdAt: Number.isFinite(created.getTime()) ? created.toISOString() : new Date(now()).toISOString(),
            source: String(item.source || 'companion').slice(0, 40), modelInfo: normaliseModelInfo(item.modelInfo)
          };
        });
      if (!messages.length) continue;
      const updatedAt = Number(raw.updatedAt) || now();
      loaded.set(target.key, {
        ...target, messages, title: typeof raw.title === 'string' ? raw.title.trim().slice(0,100) : '',
        parentSessionId: typeof raw.parentSessionId === 'string' ? raw.parentSessionId.slice(0,80) : null,
        createdAt: Number(raw.createdAt) || updatedAt, updatedAt, expiresAt: lifetime ? updatedAt + lifetime : null
      });
    }
    sessions.clear();
    for (const [key, value] of loaded) sessions.set(key, value);
  }

  function restoreBackup() {
    const temporary = filePath + '.restore-' + process.pid;
    fs.copyFileSync(backupPath, temporary);
    try { fs.chmodSync(temporary, 0o600); } catch {}
    const restoreFd = fs.openSync(temporary, 'r');
    try { syncFileBestEffort(restoreFd); } finally { fs.closeSync(restoreFd); }
    fs.renameSync(temporary, filePath);
  }

  function load() {
    if (!filePath) return;
    const hasPrimary = fs.existsSync(filePath), hasBackup = fs.existsSync(backupPath);
    if (!hasPrimary && !hasBackup) return;
    let primaryError = null;
    if (hasPrimary) {
      try {
        readArchive(filePath);
        // Bootstrap a verified recovery copy for archives created by older
        // releases, before the first new message is sent.
        const bootstrapTemporary = backupPath + '.bootstrap-' + process.pid;
        try {
          fs.copyFileSync(filePath, bootstrapTemporary);
          try { fs.chmodSync(bootstrapTemporary, 0o600); } catch {}
          const backupFd = fs.openSync(bootstrapTemporary, 'r');
          try { syncFileBestEffort(backupFd); } finally { fs.closeSync(backupFd); }
          fs.renameSync(bootstrapTemporary, backupPath);
        } catch (backupError) {
          try { fs.unlinkSync(bootstrapTemporary); } catch {}
          process.emitWarning('Aster loaded its valid Companion archive but could not refresh its recovery copy: ' + String(backupError?.message || backupError));
        }
        expire();
        return;
      } catch (error) { primaryError = error; }
    }
    if (hasBackup) {
      try {
        readArchive(backupPath);
        restoreBackup();
        recoveredFromBackup = true;
        process.emitWarning('Aster recovered its Companion conversation archive from the last verified backup. The damaged primary archive was replaced; the backup remains available.');
        expire();
        return;
      } catch (backupError) {
        throw new Error('Aster could not safely load its Companion conversation archive or its backup. Both files have been preserved; refusing to start with an empty conversation list. Primary: ' + String(primaryError?.message || 'missing') + '; backup: ' + String(backupError?.message || backupError));
      }
    }
    throw new Error('Aster could not safely load its Companion conversation archive. The original file has been preserved; refusing to start with an empty conversation list. ' + String(primaryError?.message || 'Unknown archive error'));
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
        throw new Error('Aster conversation storage reached its configured session capacity. Existing conversations were preserved; increase maxSessions or archive conversations before creating another.');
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

  function searchMessages(input = {}) {
    expire();
    const userId = String(input.userId || '');
    const guildId = input.guildId == null || input.guildId === '' ? null : String(input.guildId);
    const excludedSession = String(input.excludeChannelId || '');
    if (!/^\d{17,20}$/.test(userId)) return [];
    const query = String(input.query || '').toLowerCase().normalize('NFKC');
    const terms = [...new Set(query.match(/[\p{L}\p{N}]{3,}/gu) || [])].slice(0, 12);
    if (!terms.length) return [];
    const matches = [];
    for (const session of sessions.values()) {
      if (session.userId !== userId || session.guildId !== guildId || session.channelId === excludedSession) continue;
      for (const message of session.messages) {
        const content = String(message.content || '');
        const searchable = content.toLowerCase().normalize('NFKC');
        const matchedTerms = terms.filter(term => searchable.includes(term));
        if (!matchedTerms.length) continue;
        const ageDays = Math.max(0, (now() - new Date(message.createdAt).getTime()) / 86400000);
        const score = matchedTerms.length / terms.length + 0.15 / (1 + ageDays / 30);
        matches.push({
          role: message.role, content: content.slice(0, 6000), messageId: message.messageId,
          createdAt: message.createdAt, source: message.source, sessionId: session.channelId,
          sessionTitle: session.title || 'Previous conversation', matchedTerms, score
        });
      }
    }
    return matches.sort((a, b) => b.score - a.score || String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, Math.max(1, Math.min(20, Number(input.limit) || 8)));
  }

  function getStatus() {
    expire();
    return {
      sessions: sessions.size, maxSessions: sessionLimit, messagesPerSession,
      ttlMs: lifetime, persistence: filePath ? 'local private file with fsync and verified backup; retained across Aster restarts' : 'session-only', backupPath: backupPath || null, recoveredFromBackup
    };
  }

  load();
  return Object.freeze({ append, get, getSession, listSessions, searchMessages, setMessageStatus, rename, fork, clear, getStatus });
}

module.exports = { createAgentConversationStore };
