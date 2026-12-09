'use strict';

const crypto = require('node:crypto');

const SNOWFLAKE = /^\d{17,20}$/;
const MAX_PENDING = 100;
const DEFAULT_TTL_MS = 10 * 60 * 1000;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function validateAction(type, input) {
  const data = input && typeof input === 'object' && !Array.isArray(input) ? clone(input) : {};
  const requireId = (name) => {
    const value = String(data[name] || '');
    if (!SNOWFLAKE.test(value)) throw new Error(name + ' must be a valid Discord ID.');
    data[name] = value;
  };
  const requireContent = () => {
    const value = typeof data.content === 'string' ? data.content.trim() : '';
    if (!value || value.length > 2000) throw new Error('Message content must contain 1–2,000 characters.');
    data.content = value;
  };
  if (type === 'send_message') {
    requireId('channelId'); requireContent();
  } else if (type === 'reply_to_message') {
    requireId('channelId'); requireId('messageId'); requireContent();
  } else if (type === 'create_thread' || type === 'create_forum_post') {
    requireId('channelId');
    if (typeof data.name !== 'string' || !data.name.trim() || data.name.trim().length > 100) throw new Error('Title must contain 1–100 characters.');
    data.name = data.name.trim(); requireContent();
  } else if (type === 'edit_own_message') {
    requireId('channelId'); requireId('messageId'); requireContent();
  } else if (type === 'delete_own_message') {
    requireId('channelId'); requireId('messageId');
  } else {
    throw new Error('Unsupported action type.');
  }
  return data;
}

function describe(type, data) {
  const labels = {
    send_message: 'Send message',
    reply_to_message: 'Reply to message',
    create_thread: 'Create thread',
    create_forum_post: 'Create forum post',
    edit_own_message: 'Edit Aster message',
    delete_own_message: 'Delete Aster message'
  };
  return {
    title: labels[type],
    targetId: data.channelId,
    targetName: data.targetName || data.channelId,
    preview: type === 'delete_own_message' ? 'Delete message ' + data.messageId : data.content
  };
}

function createApprovalBroker({ discordService, ttlMs = DEFAULT_TTL_MS, now = () => Date.now() } = {}) {
  if (!discordService) throw new TypeError('discordService is required.');
  const pending = new Map();
  const idempotency = new Map();
  const destinationLimits = new Map();
  const audit = [];

  function record(entry) {
    audit.push({ ...entry, at: new Date(now()).toISOString() });
    if (audit.length > 250) audit.shift();
  }

  function expire() {
    const current = now();
    for (const [id, action] of pending) {
      if (action.status === 'pending' && action.expiresAtMs <= current) {
        action.status = 'expired';
        record({ id, client: action.client, type: action.type, status: 'expired' });
      }
    }
    for (const [id, action] of pending) {
      if (action.status !== 'pending' && current - action.createdAtMs > ttlMs * 2) {
        pending.delete(id);
        if (action.idempotencyKey) idempotency.delete(action.client + ':' + action.idempotencyKey);
      }
    }
  }

  function propose({ client = 'unknown', type, input, idempotencyKey = '' }) {
    expire();
    const clientName = String(client).slice(0, 80);
    const key = String(idempotencyKey || '').trim();
    if (key && !/^[A-Za-z0-9._:-]{8,128}$/.test(key)) throw new Error('Idempotency-Key must be 8–128 safe characters.');
    const data = validateAction(type, input);
    const fingerprint = crypto.createHash('sha256').update(type + ':' + JSON.stringify(data)).digest('hex');
    if (key) {
      const previousId = idempotency.get(clientName + ':' + key);
      const previous = previousId ? pending.get(previousId) : null;
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw new Error('Idempotency-Key was already used for a different action.');
        return publicAction(previous);
      }
    }
    const current = now();
    for (const [destination, bucket] of destinationLimits) {
      if (current - bucket.start >= 60000) destinationLimits.delete(destination);
    }
    const destinationKey = clientName + ':' + data.channelId;
    const destinationBucket = destinationLimits.get(destinationKey) || { start: current, count: 0 };
    if (current - destinationBucket.start >= 60000) {
      destinationBucket.start = current;
      destinationBucket.count = 0;
    }
    if (destinationBucket.count >= 8) throw new Error('Per-destination write rate limit exceeded. Retry after the current minute.');
    destinationBucket.count++;
    destinationLimits.set(destinationKey, destinationBucket);
    const activeCount = [...pending.values()].filter((item) => item.status === 'pending' || item.status === 'executing').length;
    if (activeCount >= MAX_PENDING) throw new Error('The pending action queue is full. Resolve existing actions first.');
    const details = describe(type, data);
    const createdAtMs = now();
    const action = {
      id: crypto.randomUUID(),
      client: clientName,
      type,
      idempotencyKey: key,
      fingerprint,
      data: Object.freeze(data),
      title: details.title,
      targetId: details.targetId,
      targetName: details.targetName,
      preview: details.preview,
      status: 'pending',
      createdAtMs,
      expiresAtMs: createdAtMs + ttlMs
    };
    pending.set(action.id, action);
    if (key) idempotency.set(clientName + ':' + key, action.id);
    record({ id: action.id, client: action.client, type, status: 'proposed', targetId: action.targetId });
    return publicAction(action);
  }

  function publicAction(action) {
    return {
      id: action.id, client: action.client, type: action.type, title: action.title,
      targetId: action.targetId, targetName: action.targetName, messageId: action.data.messageId || null, preview: action.preview, status: action.status,
      createdAt: new Date(action.createdAtMs).toISOString(),
      expiresAt: new Date(action.expiresAtMs).toISOString()
    };
  }

  function listPending() {
    expire();
    return [...pending.values()].filter((item) => item.status === 'pending')
      .sort((a, b) => a.createdAtMs - b.createdAtMs).map(publicAction);
  }

  async function approve(id, { actor = 'companion', confirmation = '' } = {}) {
    expire();
    const action = pending.get(String(id));
    if (!action || action.status !== 'pending') throw new Error('This action is no longer pending or has expired.');
    if (action.type === 'delete_own_message' && confirmation !== 'DELETE ' + action.data.messageId) {
      throw new Error('Deletion requires the exact secondary confirmation.');
    }
    action.status = 'executing';
    record({ id: action.id, client: action.client, actor, type: action.type, status: 'approved', targetId: action.targetId });
    try {
      let result;
      if (action.type === 'send_message') result = await discordService.sendMessage({ channelId: action.data.channelId, content: action.data.content });
      else if (action.type === 'reply_to_message') result = await discordService.sendMessage({ channelId: action.data.channelId, content: action.data.content, replyToMessageId: action.data.messageId });
      else if (action.type === 'create_thread') result = await discordService.createThread({ channelId: action.data.channelId, name: action.data.name, content: action.data.content });
      else if (action.type === 'create_forum_post') result = await discordService.createForumPost({ channelId: action.data.channelId, name: action.data.name, content: action.data.content });
      else if (action.type === 'edit_own_message') result = await discordService.editOwnMessage({ channelId: action.data.channelId, messageId: action.data.messageId, content: action.data.content });
      else if (action.type === 'delete_own_message') result = await discordService.deleteOwnMessage({ channelId: action.data.channelId, messageId: action.data.messageId });
      action.status = 'completed';
      record({ id: action.id, client: action.client, actor, type: action.type, status: 'completed', targetId: action.targetId });
      return { id: action.id, status: action.status, result: result && { id: result.id || result.messageId || result.threadId || null } };
    } catch (error) {
      action.status = 'failed';
      record({ id: action.id, client: action.client, actor, type: action.type, status: 'failed', targetId: action.targetId });
      throw error;
    }
  }

  function reject(id, { actor = 'companion' } = {}) {
    expire();
    const action = pending.get(String(id));
    if (!action || action.status !== 'pending') throw new Error('This action is no longer pending or has expired.');
    action.status = 'rejected';
    record({ id: action.id, client: action.client, actor, type: action.type, status: 'rejected', targetId: action.targetId });
    return { id: action.id, status: action.status };
  }

  return Object.freeze({ propose, listPending, approve, reject, getAudit: () => audit.map((item) => ({ ...item })) });
}

module.exports = { createApprovalBroker, validateAction };
