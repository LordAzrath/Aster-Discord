'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseAutonomousConversationDecision, DEFAULT_NEXT_CHECK_MS } = require('./autonomous-conversation-decision');

const MAX_DURATION_MS = 30 * 60 * 1000;
const TICK_MS = 5000;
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
        && Number.isFinite(task.endsAt) && task.endsAt > now() && Number(task.outputs || 0) < MAX_OUTPUTS
        && task.status === 'running').map(task => ({
          ...task,
          nextRunAt: Number.isFinite(task.nextRunAt) ? Math.max(now(), task.nextRunAt) : Math.max(now(), Number(task.lastOutputAt || task.startedAt || now()) + 60000)
        }));
    } catch (error) { if (error.code !== 'ENOENT') process.emitWarning('Aster autonomous conversation journal could not be loaded: ' + error.message); }
  }
  function schedule({ scope, message }) {
    if (closed) throw new Error('Autonomous conversation runner is closed.');
    const durationMs = requestedDuration(message);
    if (!durationMs) return null;
    const cleanScope = { userId: String(scope.userId), guildId: scope.guildId || null, channelId: String(scope.channelId) };
    const startedAt = now();
    const task = {
      id: crypto.randomUUID(), scope: cleanScope, message: String(message).slice(0, 4000),
      startedAt, endsAt: startedAt + durationMs, outputs: 0, lastOutputAt: 0,
      nextRunAt: startedAt, status: 'running'
    };
    tasks = tasks.filter(item => !(item.scope.userId === cleanScope.userId && item.scope.channelId === cleanScope.channelId));
    tasks.push(task);
    persist();
    setImmediate(() => { void tick(); });
    return { id: task.id, endsAt: new Date(task.endsAt).toISOString(), nextDecisionAt: new Date(task.nextRunAt).toISOString() };
  }
  async function tick() {
    if (closed || inFlight) return;
    const at = now();
    for (const item of tasks) {
      if (item.status === 'running' && item.endsAt <= at) item.status = 'completed';
    }
    const task = tasks.find(item => item.status === 'running' && item.endsAt > at && item.outputs < MAX_OUTPUTS && Number(item.nextRunAt || 0) <= at);
    if (!task) {
      const before = JSON.stringify(tasks);
      tasks = tasks.filter(item => item.status === 'running' || item.status === 'paused-provider-unavailable' || item.status === 'paused-error' || item.status === 'paused-invalid-decision');
      if (JSON.stringify(tasks) !== before) persist();
      return;
    }
    inFlight = true;
    task.lastDecisionAt = at;
    task.nextRunAt = 0;
    persist();
    try {
      const result = await respond({
        ...task.scope,
        taskType: 'companion',
        message: [
          'The owner explicitly asked you to sustain this conversation for a limited period. You may speak now, wait, or decide that the objective is complete.',
          'Do not produce a message merely because time has passed. Avoid repetitive follow-ups and do not fill the requested duration with artificial chatter. Speak only when you have a genuinely new, natural contribution.',
          'Choose when to next reassess. Return exactly one JSON object and nothing else: {"action":"message","message":"your natural conversational message","nextCheckSeconds":N}; {"action":"wait","nextCheckSeconds":N}; or {"action":"stop"}. Choose N between 45 and 240 seconds. If there is nothing worthwhile to say yet, wait. If the request is complete, stop early. Never explain this scheduling mechanism.',
          'Original owner request: ' + task.message
        ].join('\n\n')
      });
      if (result?.status === 'unavailable') {
        task.status = 'paused-provider-unavailable';
        task.lastError = 'The selected model provider is unavailable.';
        persist();
        return;
      }
      if (result?.status !== 'complete') {
        task.status = 'paused-error';
        task.lastError = String(result?.reason || 'The model did not complete its decision.').slice(0, 180);
        persist();
        return;
      }
      const decision = parseAutonomousConversationDecision(result.text);
      if (!decision.valid) {
        task.status = 'paused-invalid-decision';
        task.lastError = 'The model returned an invalid autonomous decision; no message was sent.';
        persist();
        return;
      }
      if (decision.action === 'stop') {
        task.status = 'completed';
        task.completedAt = now();
        persist();
        return;
      }
      if (decision.action === 'message' && now() < task.endsAt) {
        await append({
          ...task.scope, role: 'assistant', content: decision.message,
          messageId: 'autonomous-' + task.id + '-' + (task.outputs + 1),
          deliveryStatus: 'sent', source: 'autonomous-continuation', modelInfo: result.modelInfo || null
        });
        task.outputs += 1;
        task.lastOutputAt = now();
      }
      const nextRunAt = now() + (decision.nextCheckMs || DEFAULT_NEXT_CHECK_MS);
      task.nextRunAt = nextRunAt < task.endsAt ? nextRunAt : 0;
      if (!task.nextRunAt || task.outputs >= MAX_OUTPUTS) {
        task.status = 'completed';
        task.completedAt = now();
      }
      persist();
    } catch (error) {
      task.lastError = String(error?.message || error).slice(0, 180);
      task.status = 'paused-error';
      persist();
      process.emitWarning('Aster autonomous continuation paused: ' + task.lastError);
    } finally { inFlight = false; }
  }
  function start() {
    if (closed) throw new Error('Autonomous conversation runner is closed.');
    if (!timer) { timer = setInterval(() => { void tick(); }, Math.max(1000, Number(intervalMs) || TICK_MS)); timer.unref?.(); }
    return getStatus();
  }
  function stop() { if (timer) clearInterval(timer); timer = null; return getStatus(); }
  function getStatus() {
    return {
      active: tasks.filter(task => task.status === 'running').length,
      tasks: tasks.map(task => ({
        id: task.id, channelId: task.scope.channelId, endsAt: new Date(task.endsAt).toISOString(),
        nextDecisionAt: task.nextRunAt ? new Date(task.nextRunAt).toISOString() : null,
        outputs: task.outputs, status: task.status
      })),
      inFlight
    };
  }
  function close() { stop(); persist(); closed = true; }
  load();
  return Object.freeze({ schedule, tick, start, stop, close, getStatus, requestedDuration });
}

module.exports = { createAutonomousConversationRunner, requestedDuration, MAX_DURATION_MS, TICK_MS };
