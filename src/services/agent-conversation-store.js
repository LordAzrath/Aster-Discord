'use strict';

function createAgentConversationStore({
  maxMessages = 16, maxSessions = 100, ttlMs = 6 * 60 * 60 * 1000,
  now = () => Date.now()
} = {}) {
  const messagesPerSession = Math.max(2, Math.min(40, Number(maxMessages) || 16));
  const sessionLimit = Math.max(1, Math.min(500, Number(maxSessions) || 100));
  const lifetime = Math.max(60000, Math.min(7 * 24 * 60 * 60 * 1000, Number(ttlMs) || 6 * 60 * 60 * 1000));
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

  function expire() {
    const current = now();
    for (const [key, session] of sessions) if (session.expiresAt <= current) sessions.delete(key);
  }

  function append(input = {}) {
    expire();
    const target = scope(input);
    const role = String(input.role || 'user');
    if (!['user', 'assistant'].includes(role)) throw new Error('Conversation role must be user or assistant.');
    const content = String(input.content || '').replace(/\u0000/g, '').slice(0, 4000);
    if (!content.trim()) throw new Error('Conversation message cannot be empty.');
    const messageId = input.messageId ? String(input.messageId).slice(0, 80) : null;
    let session = sessions.get(target.key);
    if (!session) {
      if (sessions.size >= sessionLimit) {
        const oldest = [...sessions.entries()].sort((a, b) => a[1].updatedAt - b[1].updatedAt)[0];
        if (oldest) sessions.delete(oldest[0]);
      }
      session = { ...target, messages: [], createdAt: now(), updatedAt: now(), expiresAt: now() + lifetime };
      sessions.set(target.key, session);
    }
    if (messageId && session.messages.some(item => item.messageId === messageId)) return get(input);
    session.messages.push({
      role, content, messageId,
      createdAt: input.createdAt ? new Date(input.createdAt).toISOString() : new Date(now()).toISOString(),
      source: String(input.source || 'companion').slice(0, 40)
    });
    if (session.messages.length > messagesPerSession) session.messages.splice(0, session.messages.length - messagesPerSession);
    session.updatedAt = now();
    session.expiresAt = now() + lifetime;
    return get(input);
  }

  function get(input = {}) {
    expire();
    const target = scope(input);
    const session = sessions.get(target.key);
    return session ? session.messages.map(item => ({ ...item, guildId: session.guildId, channelId: session.channelId })) : [];
  }

  function clear(input = {}) {
    const target = scope(input);
    return sessions.delete(target.key);
  }

  function getStatus() {
    expire();
    return { sessions: sessions.size, maxSessions: sessionLimit, messagesPerSession, ttlMs: lifetime, persistence: 'session-only; cleared when Aster stops' };
  }

  return Object.freeze({ append, get, clear, getStatus });
}

module.exports = { createAgentConversationStore };
