'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SCHEMA_VERSION = 1;
const MAX_TASKS = 200;
const MAX_STEPS = 25;
const ACTIVE = new Set(['queued', 'running', 'waiting-approval']);
const TERMINAL = new Set(['completed', 'failed', 'cancelled']);

function text(value, limit = 1000) {
  return String(value ?? '')
    .replace(/\u0000/g, '')
    .replace(/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,}\b/g, '[REDACTED_DISCORD_TOKEN]')
    .replace(/(Bearer\s+)[^\s]+/gi, '$1[REDACTED]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
    .trim().slice(0, limit);
}

function createAgentTaskStore({ root, now = () => new Date(), ownerUserIds = [], allowedUserIds = [] } = {}) {
  if (!root) throw new TypeError('A Memory root is required.');
  const memoryRoot = path.resolve(root);
  const configuredOwners = new Set(ownerUserIds.map(String));
  const allowedActors = new Set(allowedUserIds.map(String));
  for (const id of configuredOwners) allowedActors.add(id);
  const taskDir = path.join(memoryRoot, 'Tasks');
  try { fs.mkdirSync(taskDir, { mode: 0o700 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const dirStat = fs.lstatSync(taskDir);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) throw new Error('Task storage directory must be a real directory.');
  if (process.platform !== 'win32') fs.chmodSync(taskDir, 0o700);
  const filePath = path.join(taskDir, 'tasks.json');
  let tasks = [];
  let closed = false;

  function persist() {
    const temporary = filePath + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
    if (fs.existsSync(filePath)) {
      const stat = fs.lstatSync(filePath);
      if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Task store cannot overwrite a symbolic link or non-file.');
    }
    const fd = fs.openSync(temporary, 'wx', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify({ schemaVersion: SCHEMA_VERSION, tasks }, null, 2) + '\n', 'utf8'); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    try { fs.renameSync(temporary, filePath); if (process.platform !== 'win32') fs.chmodSync(filePath, 0o600); }
    catch (error) { try { fs.unlinkSync(temporary); } catch {} throw error; }
  }

  function load() {
    if (!fs.existsSync(filePath)) return;
    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Task store must be a regular file.');
    let saved;
    try { saved = JSON.parse(fs.readFileSync(filePath, 'utf8')); }
    catch { throw new Error('Task store is invalid JSON; it was not overwritten.'); }
    if (!saved || saved.schemaVersion !== SCHEMA_VERSION || !Array.isArray(saved.tasks)) throw new Error('Task store has an unsupported schema; it was not overwritten.');
    tasks = saved.tasks.filter(task => task && typeof task === 'object' && typeof task.id === 'string').slice(-MAX_TASKS);
    let changed = false;
    for (const task of tasks) {
      if (!Number.isInteger(task.priority) || task.priority < 1 || task.priority > 5) { task.priority = 3; changed = true; }
      for (const [key, fallback] of Object.entries({ labels: [], category: 'general', deadlineAt: null, milestones: [], references: [], comments: [], snoozedUntil: null, approvalIds: [], owner: { type: 'aster', id: null, label: 'Aster' }, handoverHistory: [] })) if (task[key] === undefined) { task[key] = fallback && typeof fallback === 'object' ? JSON.parse(JSON.stringify(fallback)) : fallback; changed = true; }
      for (const step of task.steps || []) if (!Array.isArray(step.dependsOn)) { step.dependsOn = []; changed = true; }
      if (task.status === 'waiting-approval' && (!Array.isArray(task.approvalIds) || task.approvalIds.length === 0)) {
        task.status = 'failed';
        task.errorCode = 'TASK_APPROVAL_UNLINKED';
        task.resultSummary = 'This older task was waiting for approval but did not retain a verifiable approval ID. It was stopped during upgrade instead of remaining pending indefinitely. Review any outstanding approval requests and create a fresh task if needed.';
        task.updatedAt = now().toISOString();
        for (const step of task.steps || []) if (step.status === 'running') step.status = 'failed';
        task.recovery = { status: 'legacy-approval-unlinked', detectedAt: task.updatedAt };
        changed = true;
      }
      if (task.status === 'running') {
        task.status = 'interrupted';
        task.updatedAt = now().toISOString();
        task.recovery = { status: 'review-required', reason: 'Aster stopped while this task was running. No step was replayed automatically.', detectedAt: task.updatedAt };
        for (const step of task.steps || []) if (step.status === 'running') step.status = 'interrupted';
        changed = true;
      }
    }
    if (changed) persist();
  }

  function ensureOpen() { if (closed) throw new Error('Agent task store is closed.'); }
  function find(id) { return tasks.find(task => task.id === String(id)) || null; }
  function snapshot(task) { return task ? JSON.parse(JSON.stringify(task)) : null; }

  function createTask({ id = null, title, goal = '', steps = [], idempotencyKey = null, source = 'agent', priority = 3, labels = [], category = 'general', deadlineAt = null, milestones = [], references = [] } = {}) {
    ensureOpen();
    const cleanTitle = text(title, 180);
    if (!cleanTitle) throw new Error('A task title is required.');
    if (!Array.isArray(steps) || steps.length > MAX_STEPS) throw new Error('A task may contain at most 25 steps.');
    const taskPriority = Number(priority);
    if (!Number.isInteger(taskPriority) || taskPriority < 1 || taskPriority > 5) throw new Error('Task priority must be an integer from 1 to 5.');
    if (!Array.isArray(labels) || labels.length > 20 || labels.some(item => typeof item !== 'string' || item.length > 40)) throw new Error('Task labels must be a list of at most 20 short text values.');
    const cleanLabels = [...new Set(labels.map(item => text(item, 40).toLowerCase()).filter(Boolean))];
    const cleanCategory = text(category, 40).toLowerCase() || 'general';
    if (!/^[a-z0-9][a-z0-9 _.-]{0,39}$/.test(cleanCategory)) throw new Error('Task category has an invalid format.');
    const cleanDeadline = deadlineAt == null || deadlineAt === '' ? null : new Date(deadlineAt).toISOString();
    if (!Array.isArray(milestones) || milestones.length > 20) throw new Error('A task may have at most 20 milestones.');
    const cleanMilestones = milestones.map((item, index) => ({ id: 'milestone-' + (index + 1), title: text(item?.title ?? item, 120), completed: Boolean(item?.completed) })).filter(item => item.title);
    if (!Array.isArray(references) || references.length > 20) throw new Error('A task may have at most 20 references.');
    const cleanReferences = references.map(item => cleanReference(item));
    const cleanTaskOwner = { type: 'aster', id: null, label: 'Aster' };
    const cleanSteps = steps.map((step, index) => {
      const label = text(typeof step === 'string' ? step : step?.title, 180);
      if (!label) throw new Error('Every task step requires a title.');
      return {
        id: text(step?.id, 80) || 'step-' + (index + 1),
        title: label,
        status: 'pending',
        dependsOn: Array.isArray(step?.dependsOn) ? [...new Set(step.dependsOn.map(value => text(value, 80)).filter(Boolean))] : [],
        replaySafe: Boolean(step && typeof step === 'object' && step.replaySafe === true),
        idempotencyKey: text(step?.idempotencyKey, 128) || null,
        attempts: 0,
        checkpoint: null
      };
    });
    const key = text(idempotencyKey, 128);
    if (key && !/^[A-Za-z0-9._:-]{8,128}$/.test(key)) throw new Error('Task idempotency keys must be 8–128 safe characters.');
    if (new Set(cleanSteps.map(step => step.id)).size !== cleanSteps.length) throw new Error('Task step IDs must be unique.');
    const stepIds = new Set(cleanSteps.map(step => step.id));
    for (const step of cleanSteps) {
      if (step.idempotencyKey && !/^[A-Za-z0-9._:-]{8,128}$/.test(step.idempotencyKey)) throw new Error('Step idempotency keys must be 8–128 safe characters.');
      if (step.dependsOn.some(id => !stepIds.has(id) || id === step.id)) throw new Error('Task step dependencies must reference different steps in the same task.');
    }
    const graph = new Map(cleanSteps.map(step => [step.id, step.dependsOn]));
    const visiting = new Set(), visited = new Set();
    function visit(id) {
      if (visiting.has(id)) throw new Error('Task step dependencies cannot contain cycles.');
      if (visited.has(id)) return;
      visiting.add(id);
      for (const dependency of graph.get(id) || []) visit(dependency);
      visiting.delete(id); visited.add(id);
    }
    for (const step of cleanSteps) visit(step.id);
    for (const step of cleanSteps) if (step.dependsOn.length) step.status = 'blocked';
    if (key) {
      const existing = tasks.find(task => task.idempotencyKey === key);
      if (existing) {
        const existingSteps = (existing.steps || []).map(step => ({ title: step.title, replaySafe: Boolean(step.replaySafe), idempotencyKey: step.idempotencyKey || null, dependsOn: step.dependsOn || [] }));
        const requestedSteps = cleanSteps.map(step => ({ title: step.title, replaySafe: step.replaySafe, idempotencyKey: step.idempotencyKey, dependsOn: step.dependsOn }));
        const same = existing.title === cleanTitle && existing.goal === text(goal, 4000) && Number(existing.priority || 3) === taskPriority && JSON.stringify(existingSteps) === JSON.stringify(requestedSteps) && JSON.stringify(existing.labels || []) === JSON.stringify(cleanLabels) && String(existing.category || 'general') === cleanCategory && String(existing.deadlineAt || '') === String(cleanDeadline || '') && JSON.stringify(existing.milestones || []) === JSON.stringify(cleanMilestones) && JSON.stringify(existing.references || []) === JSON.stringify(cleanReferences) && JSON.stringify(existing.owner || { type: 'aster', id: null, label: 'Aster' }) === JSON.stringify(cleanTaskOwner);
        if (!same) throw new Error('Idempotency key was already used for a different task.');
        return snapshot(existing);
      }
    }
    if (tasks.filter(task => ACTIVE.has(task.status) || task.status === 'interrupted').length >= 50) throw new Error('The active task limit has been reached.');
    const createdAt = now().toISOString();
    const task = {
      id: text(id, 80) || crypto.randomUUID(),
      title: cleanTitle,
      goal: text(goal, 4000),
      source: text(source, 80) || 'agent',
      idempotencyKey: key || null,
      priority: taskPriority,
      labels: cleanLabels,
      category: cleanCategory,
      deadlineAt: cleanDeadline,
      snoozedUntil: null,
      owner: cleanTaskOwner,
      handoverHistory: [],
      milestones: cleanMilestones,
      references: cleanReferences,
      comments: [],
      status: 'queued',
      steps: cleanSteps,
      createdAt,
      updatedAt: createdAt,
      recovery: null,
      resultSummary: null,
      errorCode: null
    };
    if (find(task.id)) throw new Error('A task with that ID already exists.');
    tasks.push(task);
    if (tasks.length > MAX_TASKS) {
      const removable = tasks.findIndex(item => TERMINAL.has(item.status));
      if (removable < 0) { tasks.pop(); throw new Error('Task history is full; archive completed tasks before creating another.'); }
      tasks.splice(removable, 1);
    }
    persist();
    return snapshot(task);
  }

  function cleanReference(item) {
    if (!item || typeof item !== 'object') throw new Error('A task reference must be an object.');
    const label = text(item.label, 100), uri = text(item.uri, 500);
    if (!label || !/^(https?:\/\/|aster:)/i.test(uri)) throw new Error('Task references require a label and an http(s) or aster: URI.');
    return { label, uri };
  }

  function updateTaskDetails(id, patch = {}) {
    ensureOpen();
    const task = find(id);
    if (!task) throw new Error('Task not found.');
    const allowed = new Set(['labels', 'category', 'deadlineAt', 'milestones']);
    for (const key of Object.keys(patch)) if (!allowed.has(key)) throw new Error('Unsupported task detail: ' + key);
    if (patch.labels !== undefined) {
      if (!Array.isArray(patch.labels) || patch.labels.length > 20 || patch.labels.some(item => typeof item !== 'string' || item.length > 40)) throw new Error('Task labels must be a list of at most 20 short text values.');
      task.labels = [...new Set(patch.labels.map(item => text(item, 40).toLowerCase()).filter(Boolean))];
    }
    if (patch.category !== undefined) {
      const value = text(patch.category, 40).toLowerCase();
      if (!/^[a-z0-9][a-z0-9 _.-]{0,39}$/.test(value)) throw new Error('Task category has an invalid format.');
      task.category = value;
    }
    if (patch.deadlineAt !== undefined) task.deadlineAt = patch.deadlineAt == null || patch.deadlineAt === '' ? null : new Date(patch.deadlineAt).toISOString();
    if (patch.milestones !== undefined) {
      if (!Array.isArray(patch.milestones) || patch.milestones.length > 20) throw new Error('A task may have at most 20 milestones.');
      task.milestones = patch.milestones.map((item, index) => ({ id: 'milestone-' + (index + 1), title: text(item?.title ?? item, 120), completed: Boolean(item?.completed) })).filter(item => item.title);
    }
    task.updatedAt = now().toISOString();
    persist();
    return snapshot(task);
  }

  function addTaskComment(id, comment, actor = 'owner') {
    ensureOpen();
    const task = find(id);
    if (!task) throw new Error('Task not found.');
    const body = text(comment, 1000);
    if (!body) throw new Error('Task comment cannot be empty.');
    task.comments = Array.isArray(task.comments) ? task.comments : [];
    if (task.comments.length >= 100) throw new Error('The task comment limit has been reached.');
    task.comments.push({ id: crypto.randomUUID(), body, actor: text(actor, 80) || 'owner', at: now().toISOString() });
    task.updatedAt = now().toISOString();
    persist();
    return snapshot(task);
  }

  function addTaskReference(id, reference) {
    ensureOpen();
    const task = find(id);
    if (!task) throw new Error('Task not found.');
    task.references = Array.isArray(task.references) ? task.references : [];
    const clean = cleanReference(reference);
    if (task.references.length >= 20) throw new Error('The task reference limit has been reached.');
    if (task.references.some(item => item.uri === clean.uri)) return snapshot(task);
    task.references.push(clean);
    task.updatedAt = now().toISOString();
    persist();
    return snapshot(task);
  }

  function cleanOwner(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Task owner must be an object.');
    const type = String(input.type || 'aster');
    if (!['aster', 'owner', 'user'].includes(type)) throw new Error('Task owner type must be Aster, owner or an authorised user.');
    if (type === 'aster') return { type, id: null, label: 'Aster' };
    const id = String(input.id || '');
    if (!allowedActors.has(id)) throw new Error('Task ownership can only be assigned to a configured authorised user.');
    if (type === 'owner' && !configuredOwners.has(id)) throw new Error('Owner task assignment must target a configured owner.');
    return { type, id, label: text(input.label || (configuredOwners.has(id) ? 'Owner' : 'Authorised user'), 80) };
  }
  function assignOwner(id, owner, { actorId = null, approved = false, reason = '' } = {}) {
    ensureOpen();
    if (!actorId || !configuredOwners.has(String(actorId))) throw new Error('Task ownership changes require an authenticated configured owner.');
    if (approved !== true) throw new Error('Task ownership changes require explicit owner confirmation.');
    const task = find(id);
    if (!task) throw new Error('Task not found.');
    if (TERMINAL.has(task.status)) throw new Error('Completed, failed or cancelled tasks cannot be reassigned.');
    const nextOwner = cleanOwner(owner);
    const previousOwner = task.owner || { type: 'aster', id: null, label: 'Aster' };
    if (JSON.stringify(previousOwner) === JSON.stringify(nextOwner)) return snapshot(task);
    const at = now().toISOString();
    task.handoverHistory = [...(task.handoverHistory || []), { from: previousOwner, to: nextOwner, reason: text(reason, 500), actorId: String(actorId), at }].slice(-50);
    task.owner = nextOwner;
    task.updatedAt = at;
    persist();
    return snapshot(task);
  }
  function handover(id, target, { actorId = null, approved = false, reason = '' } = {}) {
    return assignOwner(id, target, { actorId, approved, reason: text(reason, 500) || 'Explicit owner handover' });
  }

  function snooze(id, until = null) {
    ensureOpen();
    const task = find(id);
    if (!task) throw new Error('Task not found.');
    if (TERMINAL.has(task.status) || task.status === 'interrupted') throw new Error('Only active or paused tasks can be snoozed.');
    let value = null;
    if (until !== null && until !== '') {
      const timestamp = Date.parse(until);
      if (!Number.isFinite(timestamp)) throw new Error('Snooze time must be a valid date-time.');
      const nowTime = now().getTime();
      if (timestamp <= nowTime) throw new Error('Snooze time must be in the future.');
      if (timestamp > nowTime + 366 * 24 * 60 * 60 * 1000) throw new Error('Tasks can be snoozed for at most 366 days.');
      value = new Date(timestamp).toISOString();
    }
    task.snoozedUntil = value;
    task.updatedAt = now().toISOString();
    persist();
    return snapshot(task);
  }

  function transition(id, status, { resultSummary = null, errorCode = null, approvalIds = undefined } = {}) {
    ensureOpen();
    const task = find(id);
    if (!task) throw new Error('Task not found.');
    const allowed = {
      queued: ['running', 'cancelled'],
      running: ['waiting-approval', 'paused', 'completed', 'failed', 'cancelled'],
      'waiting-approval': ['queued', 'paused', 'cancelled'],
      paused: ['cancelled'],
      interrupted: [],
      completed: [], failed: [], cancelled: []
    };
    if (!allowed[task.status]?.includes(status)) throw new Error('Invalid task transition: ' + task.status + ' -> ' + status + '.');
    if (status === 'completed' && task.steps.some(step => step.status !== 'completed')) throw new Error('A task cannot complete while planned steps remain unfinished.');
    if (status === 'paused') for (const step of task.steps) if (step.status === 'running') step.status = 'interrupted';
    if (status === 'failed') for (const step of task.steps) if (step.status === 'running') step.status = 'failed';
    task.status = status;
    task.updatedAt = now().toISOString();
    if (resultSummary !== null) task.resultSummary = text(resultSummary, 2000);
    if (errorCode !== null) task.errorCode = /^[A-Z0-9_-]{2,40}$/i.test(String(errorCode)) ? String(errorCode) : 'task-failed';
    if (approvalIds !== undefined) {
      if (!Array.isArray(approvalIds) || approvalIds.length > 20 || approvalIds.some(id => !/^[0-9a-f-]{36}$/i.test(String(id)))) throw new Error('Task approval references are invalid.');
      task.approvalIds = [...new Set(approvalIds.map(String))];
    }
    persist();
    return snapshot(task);
  }

  function checkpoint(id, { stepId, status = 'running', summary = null } = {}) {
    ensureOpen();
    const task = find(id);
    if (!task) throw new Error('Task not found.');
    if (!['running', 'completed', 'failed', 'interrupted', 'blocked'].includes(status)) throw new Error('Invalid task step status.');
    const step = task.steps.find(item => item.id === String(stepId));
    if (!step) throw new Error('Task step not found.');
    if (TERMINAL.has(task.status) || task.status === 'interrupted') throw new Error('A terminal or interrupted task cannot be checkpointed.');
    if (status === 'running' && step.dependsOn.some(id => task.steps.find(item => item.id === id)?.status !== 'completed')) throw new Error('Task step is blocked until all dependencies are completed.');
    step.status = status;
    if (status === 'running') step.attempts = Math.min(100, step.attempts + 1);
    step.checkpoint = summary === null ? step.checkpoint : { summary: text(summary, 2000), at: now().toISOString() };
    if (status === 'completed') {
      for (const candidate of task.steps) {
        if (candidate.status === 'blocked' && candidate.dependsOn.every(id => task.steps.find(item => item.id === id)?.status === 'completed')) candidate.status = 'pending';
      }
    }
    task.updatedAt = now().toISOString();
    persist();
    return snapshot(task);
  }

  function resume(id, { approved = false } = {}) {
    ensureOpen();
    const task = find(id);
    if (!task || !['interrupted', 'paused', 'waiting-approval'].includes(task.status)) throw new Error('Only an interrupted, paused or approval-waiting task can be resumed.');
    if (approved !== true) throw new Error('Resuming an interrupted task requires explicit owner approval.');
    const wasWaitingApproval = task.status === 'waiting-approval';
    const interrupted = task.steps.filter(step => step.status === 'interrupted');
    if (interrupted.some(step => !step.replaySafe || !step.idempotencyKey)) {
      throw new Error('This task contains an uncertain step. Review it manually and create a new task instead of replaying it.');
    }
    for (const step of interrupted) step.status = 'pending';
    if (task.status === 'waiting-approval') {
      for (const step of task.steps) {
        if (step.status === 'running') {
          step.status = 'completed';
          step.checkpoint = { summary: 'Owner confirmed the associated approval was completed before resuming this task.', at: now().toISOString() };
        }
      }
    }
    task.status = 'queued';
    task.approvalIds = [];
    task.recovery = { status: wasWaitingApproval ? 'owner-approved-approval-resume' : 'owner-approved-resume', approvedAt: now().toISOString() };
    task.updatedAt = now().toISOString();
    persist();
    return snapshot(task);
  }

  function resolveApproval(id, approvalId) {
    ensureOpen();
    const task = find(id);
    if (!task || task.status !== 'waiting-approval') return null;
    const target = String(approvalId || '');
    if (!(task.approvalIds || []).includes(target)) return null;
    task.approvalIds = task.approvalIds.filter(value => value !== target);
    task.updatedAt = now().toISOString();
    persist();
    if (task.approvalIds.length) return snapshot(task);
    return resume(task.id, { approved: true });
  }

  function rejectApproval(id, approvalId) {
    ensureOpen();
    const task = find(id);
    if (!task || task.status !== 'waiting-approval' || !(task.approvalIds || []).includes(String(approvalId || ''))) return null;
    return transition(task.id, 'paused', {
      resultSummary: 'A linked owner approval was rejected. The task is paused and no further steps will run.',
      approvalIds: []
    });
  }

  function retryStep(id, stepId, { approved = false, maxAttempts = 3 } = {}) {
    ensureOpen();
    const task = find(id);
    if (!task || task.status !== 'failed') throw new Error('Only a failed task can enter the controlled retry path.');
    if (approved !== true) throw new Error('Retrying a failed task requires explicit owner approval.');
    const limit = Math.max(1, Math.min(5, Number(maxAttempts) || 3));
    const step = task.steps.find(item => item.id === String(stepId));
    if (!step || step.status !== 'failed') throw new Error('The requested task step is not in a failed state.');
    if (!step.replaySafe || !step.idempotencyKey) throw new Error('This step is not marked replay-safe with an idempotency key; create a fresh task after manual review.');
    if (step.attempts >= limit) throw new Error('The bounded retry limit has been reached for this step.');
    step.status = 'pending';
    task.status = 'queued';
    task.errorCode = null;
    task.recovery = { status: 'owner-approved-retry', stepId: step.id, approvedAt: now().toISOString(), attempt: step.attempts + 1, maxAttempts: limit };
    task.updatedAt = now().toISOString();
    persist();
    return snapshot(task);
  }

  function getTask(id) { ensureOpen(); return snapshot(find(id)); }
  function listTasks({ status = null, limit = 50, includeSnoozed = false } = {}) {
    ensureOpen();
    const max = Math.max(1, Math.min(MAX_TASKS, Number(limit) || 50));
    return tasks.filter(task => (!status || task.status === status) && (includeSnoozed || !task.snoozedUntil || Date.parse(task.snoozedUntil) <= now().getTime()))
      .slice().sort((a, b) => Number(b.priority || 3) - Number(a.priority || 3) || b.updatedAt.localeCompare(a.updatedAt)).slice(0, max).map(snapshot);
  }
  function getStatus() {
    ensureOpen();
    return { path: filePath, total: tasks.length, active: tasks.filter(task => ACTIVE.has(task.status)).length, inProgress: tasks.filter(task => task.status === 'running').length, queued: tasks.filter(task => task.status === 'queued').length, interrupted: tasks.filter(task => task.status === 'interrupted').length, schemaVersion: SCHEMA_VERSION };
  }
  function close() { if (closed) return; persist(); closed = true; }

  load();
  return Object.freeze({ createTask, updateTaskDetails, addTaskComment, addTaskReference, assignOwner, handover, snooze, transition, checkpoint, resume, resolveApproval, rejectApproval, retryStep, getTask, listTasks, getStatus, close });
}

module.exports = { createAgentTaskStore, MAX_TASKS, MAX_STEPS };
