'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_DURATION_MS = 30 * 60 * 1000;
const TICK_MS = 30 * 1000;
const MAX_OUTPUTS = 60;

function safeWrite(filePath, value) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = filePath + '.' + crypto.randomBytes(5).toString('hex') + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(temp, filePath);
  if (process.platform !== 'win32') fs.chmodSync(filePath, 0o600);
}

function requestedDuration(message) {
  const text = String(message || '');
  const match = text.match(/\b(?:for|over|during|next|the next)\s+(\d{1,2})\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)\b/i);
  if (match) {
    const amount = Number(match[1]);
    const unit = match[2].toLowerCase();
    const multiplier = unit.startsWith('h') ? 3600000 : unit.startsWith('m') ? 60000 : 1000;
    return Math.max(0, Math.min(MAX_DURATION_MS, amount * multiplier));
  }
  const vague = text.match(/\b(?:for|the next|next)\s+(a few|few|several|a couple of|couple of)\s+(seconds?|minutes?)\b/i);
  if (!vague) return 0;
  const amount = /couple/.test(vague[1]) ? 2 : /few/.test(vague[1]) ? 3 : 5;
  return amount * (vague[2].startsWith('minute') ? 60000 : 1000);
}

function createAutonomousConversationRunner({ storagePath, respond, append, now = () => Date.now(), intervalMs = TICK_MS } = {}) {
  if (!storagePath || typeof respond !== 'function' || typeof append !== 'function') throw new TypeError('storagePath, respond and append are required.');
  const filePath = path.resolve(storagePath);
  let tasks = [];
  let timer = null;
  let inFlight = false;
  let closed = false;

  function persist() { safeWrite(filePath, { schemaVersion: 1, tasks }); }
  function load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (parsed?.schemaVersion !== 1 || !Array.isArray(parsed.tasks)) return;
      tasks = parsed.tasks.filter(task => task && typeof task.id === 'string' && typeof task.message === 'string'
        && task.scope && typeof task.scope.userId === 'string' && typeof task.scope.channelId === 'string'
        && Number.isFinite(task.endsAt) && task.endsAt > now() && Number(task.outputs || 0) < MAX_OUTPUTS);
    } catch (error) { if (error.code !== 'ENOENT') process.emitWarning('Aster autonomous conversation journal could not be loaded: ' + error.message); }
  }
  function schedule({ scope, message }) {
    if (closed) throw new Error('Autonomous conversation runner is closed.');
    const durationMs = requestedDuration(message);
    if (!durationMs) return null;
    const cleanScope = { userId: String(scope.userId), guildId: scope.guildId || null, channelId: String(scope.channelId) };
    const task = { id: crypto.randomUUID(), scope: cleanScope, message: String(message).slice(0, 4000), startedAt: now(), endsAt: now() + durationMs, outputs: 0, lastOutputAt: 0, status: 'running' };
    tasks = tasks.filter(item => !(item.scope.userId === cleanScope.userId && item.scope.channelId === cleanScope.channelId));
    tasks.push(task);
    persist();
    setImmediate(() => { void tick(); });
    return { id: task.id, endsAt: new Date(task.endsAt).toISOString(), intervalMs };
  }
  async function tick() {
    if (closed || inFlight) return;
    const task = tasks.find(item => item.status === 'running' && item.endsAt > now() && item.outputs < MAX_OUTPUTS && now() - item.lastOutputAt >= intervalMs);
    if (!task) {
      const before = tasks.length;
      tasks = tasks.filter(item => item.status === 'running' && item.endsAt > now() && item.outputs < MAX_OUTPUTS);
      if (tasks.length !== before) persist();
      return;
    }
    inFlight = true;
    task.lastOutputAt = now();
    persist();
    try {
      const result = await respond({
        ...task.scope,
        taskType: 'companion',
        message: 'Continue the conversation below without waiting for another user message. The owner explicitly requested sustained conversation for a limited duration. Keep the same topic and tone, add a meaningful new thought rather than repeating yourself, and do not announce that you are a scheduled task. Original request: ' + task.message,
      });
      if (now() < task.endsAt && result?.status === 'complete' && String(result.text || '').trim()) {
        const content = String(result.text).trim().slice(0, 12000);
        await append({ ...task.scope, role: 'assistant', content, messageId: 'autonomous-' + task.id + '-' + (task.outputs + 1), deliveryStatus: 'sent', source: 'autonomous-continuation', modelInfo: result.modelInfo || null });
        task.outputs += 1;
        task.lastOutputAt = now();
        persist();
      } else if (result?.status === 'unavailable') {
        task.status = 'paused-provider-unavailable';
        persist();
      }
    } catch (error) {
      task.lastError = String(error?.message || error).slice(0, 180);
      task.status = 'paused-error';
      persist();
      process.emitWarning('Aster autonomous continuation paused: ' + task.lastError);
    } finally { inFlight = false; }
  }
  function start() {
    if (closed) throw new Error('Autonomous conversation runner is closed.');
    if (!timer) { timer = setInterval(() => { void tick(); }, Math.max(5000, Number(intervalMs) || TICK_MS)); timer.unref?.(); }
    return getStatus();
  }
  function stop() { if (timer) clearInterval(timer); timer = null; return getStatus(); }
  function getStatus() { return { active: tasks.filter(task => task.status === 'running').length, tasks: tasks.map(task => ({ id: task.id, channelId: task.scope.channelId, endsAt: new Date(task.endsAt).toISOString(), outputs: task.outputs, status: task.status })), inFlight }; }
  function close() { stop(); persist(); closed = true; }
  load();
  return Object.freeze({ schedule, tick, start, stop, close, getStatus, requestedDuration });
}

module.exports = { createAutonomousConversationRunner, requestedDuration, MAX_DURATION_MS, TICK_MS };
