'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SNOWFLAKE = /^\d{17,20}$/;
const MAX_CONTENT = 2000;
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const MAX_SCHEDULE_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

function parseZonedDateTime(value) {
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(text)) {
    throw new Error('Scheduled times must be ISO-8601 date-times with an explicit Z or UTC offset.');
  }
  const parsed = Date.parse(text);
  if (!Number.isFinite(parsed)) throw new Error('Scheduled time is not a valid date-time.');
  return parsed;
}

function atomicWrite(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  if (fs.existsSync(filePath)) {
    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Delivery journal must be a regular file.');
  }
  const temporary = filePath + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
  const fd = fs.openSync(temporary, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(value, null, 2) + '\n', 'utf8');
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  try {
    fs.renameSync(temporary, filePath);
    if (process.platform !== 'win32') fs.chmodSync(filePath, 0o600);
  } catch (error) {
    try { fs.unlinkSync(temporary); } catch {}
    throw error;
  }
}

function createDiscordDeliveryScheduler({
  storagePath, discordService, codeWorkspace = null, now = () => Date.now(),
  intervalMs = 1000, replyWindowMs = DEFAULT_REPLY_WINDOW_MS, isPaused = null
} = {}) {
  if (!storagePath || !discordService) throw new TypeError('storagePath and discordService are required.');
  const filePath = path.resolve(storagePath);
  const replyWindow = Math.max(60000, Math.min(7 * 24 * 60 * 60 * 1000, Number(replyWindowMs) || DEFAULT_REPLY_WINDOW_MS));
  let items = [];
  let timer = null;
  let inFlight = false;
  let closed = false;

  function persist() { atomicWrite(filePath, { schemaVersion: 1, items: items.slice(-500) }); }

  function cleanItem(item) {
    return {
      id: item.id, mode: item.mode, status: item.status, channelId: item.channelId,
      channelName: item.channelName || null, guildId: item.guildId,
      content: item.content || null, fileName: item.fileName || null,
      fileHash: item.fileHash || null, scheduledAt: new Date(item.scheduledAtMs).toISOString(),
      createdAt: new Date(item.createdAtMs).toISOString(),
      approvedAt: item.approvedAtMs ? new Date(item.approvedAtMs).toISOString() : null,
      sentAt: item.sentAtMs ? new Date(item.sentAtMs).toISOString() : null,
      messageId: item.messageId || null, messageUrl: item.messageUrl || null,
      replyDeadline: item.replyDeadlineMs ? new Date(item.replyDeadlineMs).toISOString() : null,
      repliedAt: item.repliedAtMs ? new Date(item.repliedAtMs).toISOString() : null,
      replyMessageId: item.replyMessageId || null,
      deliveryDelayMs: Number.isFinite(item.deliveryDelayMs) ? item.deliveryDelayMs : null,
      lastError: item.lastError || null, attempts: item.attempts || 0,
      expiresAt: new Date(item.expiresAtMs).toISOString()
    };
  }

  function restore() {
    if (!fs.existsSync(filePath)) return;
    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Delivery journal must be a regular file.');
    let saved;
    try { saved = JSON.parse(fs.readFileSync(filePath, 'utf8')); }
    catch { throw new Error('Delivery journal is invalid JSON; it was not overwritten.'); }
    if (!saved || saved.schemaVersion !== 1 || !Array.isArray(saved.items)) throw new Error('Delivery journal has an unsupported schema.');
    items = saved.items.filter(item => item && /^[a-f0-9-]{36}$/i.test(String(item.id || ''))
      && SNOWFLAKE.test(String(item.channelId || '')) && SNOWFLAKE.test(String(item.guildId || ''))
      && ['scheduled', 'opener', 'immediate', 'restart-opener'].includes(item.mode)
      && Number.isFinite(item.createdAtMs) && Number.isFinite(item.scheduledAtMs)
      && Number.isFinite(item.expiresAtMs)).slice(-500);
    for (const item of items) {
      // A process crash during a Discord request has an unknowable outcome. Never
      // resend automatically: that could create a duplicate public message.
      if (item.status === 'sending') {
        item.status = 'delivery-unknown';
        item.lastError = 'Aster restarted while Discord delivery was in progress. Check the channel before taking any further action.';
      }
      if (item.status === 'awaiting-reply' && item.replyDeadlineMs <= now()) item.status = 'closed-no-reply';
    }
    persist();
  }

  async function propose(input = {}, { client = 'aster-ai', idempotencyKey = '' } = {}) {
    if (closed) throw new Error('Delivery scheduler is closed.');
    const channelId = String(input.channelId || '');
    if (!SNOWFLAKE.test(channelId)) throw new Error('channelId must be a valid Discord ID.');
    const channel = await discordService.getChannelInfo({ channelId });
    const mode = String(input.mode || 'scheduled');
    if (!['scheduled', 'opener', 'immediate', 'restart-opener'].includes(mode)) throw new Error('Delivery mode must be scheduled, opener or immediate.');
    const content = typeof input.content === 'string' ? input.content.trim() : '';
    const fileName = input.fileName == null ? null : String(input.fileName);
    if (Boolean(content) === Boolean(fileName)) throw new Error('Provide either message content or one Code workspace file attachment.');
    if (content && content.length > MAX_CONTENT) throw new Error('Discord message content cannot exceed 2,000 characters.');
    if (fileName) {
      if (!codeWorkspace) throw new Error('Code workspace attachments are unavailable.');
      const file = codeWorkspace.readFile(fileName);
      if (Buffer.byteLength(file.content, 'utf8') > MAX_ATTACHMENT_BYTES) throw new Error('The selected file exceeds the 8 MiB attachment limit.');
    }
    let scheduledAtMs = now();
    if (mode === 'restart-opener' && input.scheduledAt) throw new Error('A restart opener is armed for the next Aster start and cannot also have a scheduled time.');
    if (mode === 'scheduled') {
      const parsed = parseZonedDateTime(input.scheduledAt);
      if (parsed < now() + 1000) throw new Error('Choose a scheduled time at least one second in the future, or use immediate mode.');
      if (parsed > now() + MAX_SCHEDULE_AHEAD_MS) throw new Error('Scheduled deliveries can be at most 30 days ahead.');
      scheduledAtMs = parsed;
    } else if (input.scheduledAt) {
      const parsed = parseZonedDateTime(input.scheduledAt);
      if (parsed < now() + 1000 || parsed > now() + MAX_SCHEDULE_AHEAD_MS) throw new Error('Optional opener time must be between one second and 30 days ahead.');
      scheduledAtMs = parsed;
    }
    const attachment = fileName ? codeWorkspace.readFile(fileName) : null;
    const key = String(idempotencyKey || '').trim();
    if (key && !/^[A-Za-z0-9._:-]{8,128}$/.test(key)) throw new Error('Idempotency-Key must be 8–128 safe characters.');
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify({ channelId, mode, content: content || null, fileName, fileHash: attachment?.fileHash || null, scheduledAtMs: (mode === 'scheduled' || input.scheduledAt) ? scheduledAtMs : null })).digest('hex');
    if (key) {
      const previous = items.find(entry => entry.client === String(client).slice(0, 80) && entry.idempotencyKey === key);
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw new Error('Idempotency-Key was already used for a different delivery.');
        return cleanItem(previous);
      }
    }
    if (['opener', 'restart-opener'].includes(mode) && items.some(item =>
      item.channelId === channelId && ['opener', 'restart-opener'].includes(item.mode)
      && ['pending-approval', 'scheduled', 'armed-for-restart', 'awaiting-reply', 'delivery-unknown'].includes(item.status)
    )) throw new Error('This channel already has an active or uncertain one-shot opener. Resolve it before proposing another.');
    if (items.length >= 500) {
      const terminal = new Set(['sent', 'replied', 'closed-no-reply', 'cancelled']);
      items = items.filter(item => !terminal.has(item.status));
      if (items.length >= 500) throw new Error('The Discord delivery outbox is full. Close or review completed entries before adding another proposal.');
    }
    const createdAtMs = now();
    const item = {
      id: crypto.randomUUID(), client: String(client).slice(0, 80), idempotencyKey: key, fingerprint, mode, status: 'pending-approval',
      channelId, channelName: channel.name, guildId: channel.guildId,
      content: content || null, fileName, fileHash: attachment?.fileHash || null,
      scheduledAtMs, createdAtMs, approvedAtMs: null, sentAtMs: null,
      messageId: null, messageUrl: null, replyDeadlineMs: null, repliedAtMs: null,
      replyMessageId: null, deliveryDelayMs: null, lastError: null, attempts: 0,
      expiresAtMs: createdAtMs + MAX_SCHEDULE_AHEAD_MS
    };
    items.push(item);
    persist();
    // The API/tool layer has already verified owner identity plus the
    // delivery scope for this client; record that client as the actor
    // instead of a synthetic self-approval.
    return approve(item.id, { actor: item.client, fireNow: mode === 'immediate', policyAuthorized: true });
  }

  async function approve(id, { actor = 'owner-companion', fireNow = false, policyAuthorized = false } = {}) {
    const item = items.find(entry => entry.id === String(id));
    if (!item || item.status !== 'pending-approval' || item.expiresAtMs <= now()) throw new Error('This delivery proposal is no longer pending or has expired.');
    if (!policyAuthorized && String(actor) === item.client) {
      throw new Error('A client cannot approve its own delivery proposal.');
    }
    item.approvedAtMs = now();
    if (fireNow) item.scheduledAtMs = now();
    item.status = item.mode === 'restart-opener' && !fireNow ? 'armed-for-restart' : 'scheduled';
    item.approvedBy = String(actor).slice(0, 80);
    persist();
    if (item.status === 'scheduled' && item.scheduledAtMs <= now()) await tick();
    return cleanItem(item);
  }

  async function fireNow(id, { actor = 'owner-companion' } = {}) {
    const item = items.find(entry => entry.id === String(id));
    if (!item) throw new Error('Delivery not found.');
    if (item.status === 'pending-approval') return approve(id, { actor, fireNow: true });
    if (!['scheduled', 'armed-for-restart'].includes(item.status)) throw new Error('Only a pending, scheduled or restart-armed delivery can be released now.');
    item.status = 'scheduled';
    item.scheduledAtMs = now();
    item.updatedAtMs = now();
    item.lastError = null;
    persist();
    await tick();
    return get(id);
  }

  function cancel(id, { actor = 'owner-companion' } = {}) {
    const item = items.find(entry => entry.id === String(id));
    if (!item || !['pending-approval', 'scheduled', 'armed-for-restart'].includes(item.status)) throw new Error('Only a pending or scheduled delivery can be cancelled.');
    item.status = 'cancelled';
    item.cancelledBy = String(actor).slice(0, 80);
    item.cancelledAtMs = now();
    persist();
    return cleanItem(item);
  }

  function reschedule(id, scheduledAt, { actor = 'owner-companion' } = {}) {
    const item = items.find(entry => entry.id === String(id));
    if (!item || item.status !== 'scheduled') throw new Error('Only an approved scheduled delivery can be rescheduled.');
    const parsed = parseZonedDateTime(scheduledAt);
    if (parsed < now() + 1000 || parsed > now() + MAX_SCHEDULE_AHEAD_MS) throw new Error('New delivery time must be between one second and 30 days ahead.');
    item.scheduledAtMs = parsed;
    item.rescheduledBy = String(actor).slice(0, 80);
    item.rescheduledAtMs = now();
    persist();
    return cleanItem(item);
  }

  async function tick() {
    if (closed || inFlight) return { skipped: true };
    // Panic stop: due deliveries stay scheduled (not cancelled) and fire
    // after the owner clears the stop.
    if (typeof isPaused === 'function' && isPaused()) return { skipped: true, paused: true };
    inFlight = true;
    try {
      for (const item of items) {
        if (item.status === 'awaiting-reply' && item.replyDeadlineMs <= now()) {
          item.status = 'closed-no-reply';
          persist();
        }
      }
      const due = items.filter(item => item.status === 'scheduled' && item.scheduledAtMs <= now())
        .sort((a, b) => a.scheduledAtMs - b.scheduledAtMs).slice(0, 1)[0];
      if (!due) return { idle: true };
      try {
        const currentChannel = await discordService.getChannelInfo({ channelId: due.channelId });
        if (String(currentChannel.guildId) !== String(due.guildId)) throw new Error('The destination channel changed servers after approval.');
      } catch (error) {
        if (/not connected|not ready/i.test(String(error?.message || error))) {
          const offlineNote = 'Discord is offline. The approved delivery remains scheduled and will be retried after reconnection.';
          if (due.lastError !== offlineNote) { due.lastError = offlineNote; persist(); }
          return { waitingForGateway: true, delivery: cleanItem(due) };
        }
        due.status = 'failed';
        due.lastError = String(error?.message || error).slice(0, 240);
        persist();
        return { failed: true, delivery: cleanItem(due) };
      }
      due.status = 'sending';
      due.attempts = (due.attempts || 0) + 1;
      due.sendStartedAtMs = now();
      persist();
      try {
        let sent;
        if (due.fileName) {
          const file = codeWorkspace.readFile(due.fileName);
          if (file.fileHash !== due.fileHash) throw new Error('The Code workspace file changed after delivery approval. Submit a fresh proposal.');
          sent = await discordService.sendAttachment({ channelId: due.channelId, name: due.fileName, content: file.content });
        } else {
          sent = await discordService.sendMessage({ channelId: due.channelId, content: due.content, payload: { content: due.content, nonce: due.id.replaceAll('-', '').slice(0, 25), enforceNonce: true } });
        }
        due.status = ['opener', 'restart-opener'].includes(due.mode) ? 'awaiting-reply' : 'sent';
        due.sentAtMs = now();
        due.messageId = sent?.id || null;
        due.messageUrl = sent?.url || null;
        due.deliveryDelayMs = Math.max(0, due.sentAtMs - due.scheduledAtMs);
        due.replyDeadlineMs = ['opener', 'restart-opener'].includes(due.mode) ? due.sentAtMs + replyWindow : null;
        due.lastError = null;
        persist();
        return { sent: true, delivery: cleanItem(due) };
      } catch (error) {
        // A network error may happen after Discord accepted a message. Treat
        // the outcome as uncertain rather than automatically retrying it.
        const message = String(error?.message || error).slice(0, 240);
        const definitelyNotSent = message.includes('Code workspace file changed after delivery approval');
        due.status = definitelyNotSent ? 'failed' : 'delivery-unknown';
        due.lastError = message;
        persist();
        return definitelyNotSent ? { failed: true, delivery: cleanItem(due) } : { uncertain: true, delivery: cleanItem(due) };
      }
    } finally { inFlight = false; }
  }

  function observeMessage({ channelId, authorIsBot = false, authorAllowed = true, messageId = null, createdAt = null } = {}) {
    if (authorIsBot || !authorAllowed || !SNOWFLAKE.test(String(channelId || ''))) return null;
    const at = createdAt ? Date.parse(createdAt) : now();
    if (!Number.isFinite(at)) return null;
    const item = items.filter(entry => entry.status === 'awaiting-reply' && entry.channelId === String(channelId)
      && at >= entry.sentAtMs && at <= entry.replyDeadlineMs).sort((a, b) => b.sentAtMs - a.sentAtMs)[0];
    if (!item) return null;
    item.status = 'replied';
    item.repliedAtMs = at;
    item.replyMessageId = messageId ? String(messageId) : null;
    persist();
    return cleanItem(item);
  }

  function resolveUnknown(id, { sent, messageId = null, messageUrl = null, actor = 'owner-companion' } = {}) {
    const item = items.find(entry => entry.id === String(id));
    if (!item || item.status !== 'delivery-unknown' || typeof sent !== 'boolean') throw new Error('A delivery-unknown item and an explicit sent true/false decision are required.');
    if (messageId != null && !SNOWFLAKE.test(String(messageId))) throw new Error('messageId must be a valid Discord ID.');
    if (messageUrl != null && !/^https:\/\/discord\.com\/channels\/\d{17,20}\/\d{17,20}\/\d{17,20}$/.test(String(messageUrl))) throw new Error('messageUrl must be a Discord message URL.');
    item.resolvedBy = String(actor).slice(0, 80);
    item.resolvedAtMs = now();
    item.lastError = sent ? 'Owner confirmed that Discord accepted this delivery.' : 'Owner confirmed that Discord did not accept this delivery.';
    if (sent) {
      item.status = ['opener', 'restart-opener'].includes(item.mode) ? 'awaiting-reply' : 'sent';
      item.sentAtMs = item.sentAtMs || now();
      item.messageId = messageId ? String(messageId) : item.messageId || null;
      item.messageUrl = messageUrl ? String(messageUrl) : item.messageUrl || null;
      item.deliveryDelayMs = Math.max(0, item.sentAtMs - item.scheduledAtMs);
      item.replyDeadlineMs = item.status === 'awaiting-reply' ? item.sentAtMs + replyWindow : null;
    } else {
      item.status = 'failed';
    }
    persist();
    return cleanItem(item);
  }

  function list({ limit = 100, includeClosed = true } = {}) {
    const max = Math.max(1, Math.min(200, Number(limit) || 100));
    const visible = includeClosed ? items : items.filter(item => !['sent', 'replied', 'closed-no-reply', 'cancelled'].includes(item.status));
    return visible.slice(-max).reverse().map(cleanItem);
  }

  function get(id) {
    const item = items.find(entry => entry.id === String(id));
    return item ? cleanItem(item) : null;
  }

  function start() {
    if (closed) throw new Error('Delivery scheduler is closed.');
    if (!timer) {
      for (const item of items) {
        if (item.status === 'armed-for-restart') { item.status = 'scheduled'; item.scheduledAtMs = now(); }
      }
      persist();
      timer = setInterval(() => { void tick(); }, Math.max(250, Math.min(5000, Number(intervalMs) || 1000)));
      timer.unref?.();
      void tick();
    }
    return getStatus();
  }

  function stop() { if (timer) clearInterval(timer); timer = null; return getStatus(); }
  function getStatus() {
    return {
      pendingApproval: items.filter(item => item.status === 'pending-approval').length,
      scheduled: items.filter(item => item.status === 'scheduled').length,
      awaitingReply: items.filter(item => item.status === 'awaiting-reply').length,
      armedForRestart: items.filter(item => item.status === 'armed-for-restart').length,
      deliveryUnknown: items.filter(item => item.status === 'delivery-unknown').length,
      inFlight,
      items: list({ limit: 20 })
    };
  }
  function close() { stop(); closed = true; persist(); }

  restore();
  return Object.freeze({ propose, approve, fireNow, cancel, reschedule, resolveUnknown, tick, observeMessage, list, get, getStatus, start, stop, close });
}

module.exports = { createDiscordDeliveryScheduler, MAX_SCHEDULE_AHEAD_MS, DEFAULT_REPLY_WINDOW_MS, MAX_ATTACHMENT_BYTES };
