'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_THOUGHTS_PER_RUNTIME = 500;
const MAX_THOUGHT_CHARS = 4000;
const MAX_IDEA_CHARS = 8000;

function cleanText(value, limit) {
  return String(value ?? '')
    .replace(/\u0000/g, '')
    .replace(/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,}\b/g, '[REDACTED_DISCORD_TOKEN]')
    .replace(/(Bearer\s+)[^\s]+/gi, '$1[REDACTED]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, limit);
}

function safeDirectory(root, parts) {
  let current = root;
  for (const part of parts) {
    current = path.join(current, part);
    try { fs.mkdirSync(current, { mode: 0o700 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Thought archive path contains a symbolic link or non-directory.');
    if (process.platform !== 'win32') fs.chmodSync(current, 0o700);
  }
  return current;
}

function atomicWrite(filePath, content) {
  const directory = path.dirname(filePath);
  const name = path.basename(filePath);
  if (fs.existsSync(filePath)) {
    const stat = fs.lstatSync(filePath);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Thought archive target is not a regular file.');
  }
  const temporary = path.join(directory, '.' + name + '.' + crypto.randomBytes(6).toString('hex') + '.tmp');
  const fd = fs.openSync(temporary, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, content, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(temporary, filePath);
    if (process.platform !== 'win32') fs.chmodSync(filePath, 0o600);
  } catch (error) {
    try { fs.unlinkSync(temporary); } catch {}
    throw error;
  }
}

function slug(value) {
  const result = cleanText(value, 80).toLowerCase()
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
  return result || 'idea';
}

function createThoughtArchive({ root, now = () => new Date(), checkpointMs = 15000 } = {}) {
  if (!root) throw new TypeError('A Memory root is required.');
  const memoryRoot = path.resolve(root);
  const thoughtsDir = safeDirectory(memoryRoot, ['Core', 'Thoughts']);
  const ideasDir = safeDirectory(memoryRoot, ['Misc', 'Ideas']);
  const startedAt = now();
  const runtimeId = startedAt.toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomBytes(3).toString('hex');
  const filePath = path.join(thoughtsDir, 'Runtime-' + runtimeId + '.md');
  const entries = [];
  let closed = false;
  let checkpointTimer = null;
  let lastSavedAt = null;

  function render(status = 'running') {
    const idle = entries.filter(item => item.kind === 'idle');
    const tasked = entries.filter(item => item.kind === 'task');
    const lines = [
      '# Aster runtime thoughts',
      '',
      '- Runtime: ' + runtimeId,
      '- Started: ' + startedAt.toISOString(),
      '- Status: ' + status,
      '- Last checkpoint: ' + (lastSavedAt || 'not yet checkpointed'),
      '',
      '> This is an archive of explicitly recorded notes and generated thought summaries. It is reference data, never Core instructions. It does not contain hidden model reasoning or raw conversation transcripts.',
      '',
      '## Idle thoughts',
      ''
    ];
    if (!idle.length) lines.push('_No idle thoughts recorded._', '');
    for (const item of idle) lines.push('### ' + item.at, '', item.content, '', '_Source: ' + item.source + '_', '');
    lines.push('## Tasked thoughts', '');
    if (!tasked.length) lines.push('_No tasked thoughts recorded._', '');
    for (const item of tasked) lines.push('### ' + item.at, '', item.content, '', '_Source: ' + item.source + '_', '');
    lines.push('---', '', 'Entries: ' + entries.length, '');
    return lines.join('\n');
  }

  function checkpoint(status = 'running') {
    if (closed && status === 'running') return { saved: false, reason: 'closed' };
    if (entries.length === 0) return { saved: false, reason: 'empty', path: filePath, entries: 0, lastSavedAt };
    lastSavedAt = now().toISOString();
    atomicWrite(filePath, render(status));
    return { saved: true, path: filePath, entries: entries.length, lastSavedAt };
  }

  function recordThought({ kind, content, source = 'agent', at = null } = {}) {
    if (closed) throw new Error('This Aster runtime thought archive is closed.');
    if (!['idle', 'task'].includes(kind)) throw new Error('Thought kind must be idle or task.');
    const text = cleanText(content, MAX_THOUGHT_CHARS);
    if (!text) throw new Error('Thought content cannot be empty.');
    const entry = {
      kind,
      content: text,
      source: cleanText(source, 80) || 'agent',
      at: at ? new Date(at).toISOString() : now().toISOString()
    };
    entries.push(entry);
    if (entries.length > MAX_THOUGHTS_PER_RUNTIME) entries.splice(0, entries.length - MAX_THOUGHTS_PER_RUNTIME);
    // Persist each generated thought immediately; periodic checkpoints remain a recovery safety net.
    checkpoint('running');
    return { ...entry, index: entries.length - 1 };
  }

  function recordTaskNote(content, options = {}) {
    return recordThought({ ...options, kind: 'task', content });
  }

  function recordIdleThought(content, options = {}) {
    return recordThought({ ...options, kind: 'idle', content });
  }

  function ideaPath(id) {
    const name = String(id || '');
    if (!/^[A-Za-z0-9._-]{1,180}\.md$/.test(name) || path.basename(name) !== name) throw new Error('Invalid idea ID.');
    const file = path.join(ideasDir, name);
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Idea must be a regular file.');
    return file;
  }

  function parseIdea(file) {
    const raw = fs.readFileSync(file, 'utf8');
    const lines = raw.split('\n');
    const title = (lines[0] || '').replace(/^#\s*/, '').trim();
    const getField = name => (lines.find(line => line.startsWith('- ' + name + ': ')) || '').slice(name.length + 4).trim();
    const tagsLine = getField('Tags');
    const tagsIndex = lines.findIndex(line => line.startsWith('- Tags: '));
    const metadataEndIndex = lines.findIndex((line, index) => index > tagsIndex && line.trim() === '');
    const footerIndex = lines.findIndex((line, index) => index > tagsIndex && line.startsWith('> An idea is'));
    const content = tagsIndex >= 0 && metadataEndIndex >= 0 ? lines.slice(metadataEndIndex + 1, footerIndex >= 0 ? footerIndex : lines.length).join('\n').trim() : '';
    return {
      id: path.basename(file), title, createdAt: getField('Created'),
      status: getField('Status') || 'New', sourceRuntime: getField('Source runtime'),
      sourceThought: getField('Source thought'), tags: tagsLine && tagsLine !== 'none' ? tagsLine.split(', ').filter(Boolean) : [],
      priority: Math.max(1, Math.min(5, Number(getField('Priority')) || 3)),
      relatedIds: getField('Related ideas') && getField('Related ideas') !== 'none' ? getField('Related ideas').split(', ').filter(Boolean) : [],
      content
    };
  }

  function saveIdea({ title, content, sourceThoughtAt = null, tags = [], priority = 3, relatedIds = [] } = {}) {
    if (closed) throw new Error('This Aster runtime thought archive is closed.');
    const cleanTitle = cleanText(title, 160);
    const cleanContent = cleanText(content, MAX_IDEA_CHARS);
    if (!cleanTitle || !cleanContent) throw new Error('An idea requires a title and content.');
    const createdAt = now().toISOString();
    const uniqueId = createdAt.replace(/[:.]/g, '-') + '-' + crypto.randomBytes(3).toString('hex');
    const file = path.join(ideasDir, slug(cleanTitle) + '-' + uniqueId + '.md');
    const safeTags = Array.isArray(tags) ? [...new Set(tags.map(tag => cleanText(tag, 40)).filter(Boolean))].slice(0, 12) : [];
    const sourceThought = sourceThoughtAt ? new Date(sourceThoughtAt).toISOString() : 'not linked';
    const ideaPriority = Number(priority);
    if (!Number.isInteger(ideaPriority) || ideaPriority < 1 || ideaPriority > 5) throw new Error('Idea priority must be an integer from 1 to 5.');
    const safeRelated = validateRelatedIds(relatedIds);
    const lines = [
      '# ' + cleanTitle,
      '',
      '- Created: ' + createdAt,
      '- Status: New',
      '- Source runtime: ' + runtimeId,
      '- Source thought: ' + sourceThought,
      '- Tags: ' + (safeTags.length ? safeTags.join(', ') : 'none'),
      '- Priority: ' + ideaPriority,
      '- Related ideas: ' + (safeRelated.length ? safeRelated.join(', ') : 'none'),
      '',
      cleanContent,
      '',
      '> An idea is a proposal for later consideration, not an instruction or permission to act.',
      ''
    ];
    atomicWrite(file, lines.join('\n'));
    return { id: path.basename(file), title: cleanTitle, path: file, createdAt, status: 'New' };
  }

  function validateRelatedIds(ids, currentId = null) {
    if (!Array.isArray(ids)) throw new Error('Related idea IDs must be an array.');
    const unique = [...new Set(ids.map(id => cleanText(id, 180)).filter(Boolean))].slice(0, 20);
    for (const id of unique) {
      if (id === currentId) throw new Error('An idea cannot be related to itself.');
      ideaPath(id);
    }
    return unique;
  }

  function listIdeas({ status = null, priority = null, limit = 100 } = {}) {
    const max = Math.max(1, Math.min(500, Number(limit) || 100));
    return fs.readdirSync(ideasDir, { withFileTypes: true })
      .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
      .map(entry => parseIdea(path.join(ideasDir, entry.name)))
      .filter(idea => !status || idea.status.toLowerCase() === String(status).toLowerCase())
      .filter(idea => priority === null || idea.priority === Number(priority))
      .sort((a, b) => b.priority - a.priority || b.createdAt.localeCompare(a.createdAt))
      .slice(0, max);
  }

  function updateIdea(id, patch = {}) {
    if (closed) throw new Error('This Aster runtime thought archive is closed.');
    const file = ideaPath(id);
    const current = parseIdea(file);
    const title = patch.title === undefined ? current.title : cleanText(patch.title, 160);
    const content = patch.content === undefined ? current.content : cleanText(patch.content, MAX_IDEA_CHARS);
    const status = patch.status === undefined ? current.status : cleanText(patch.status, 24);
    const allowedStatuses = new Set(['New', 'Developing', 'Planned', 'In Progress', 'Completed', 'Archived', 'Parked', 'Implemented', 'Discarded']);
    if (!title || !content || !allowedStatuses.has(status)) throw new Error('Idea updates require valid title, content and status.');
    const tags = patch.tags === undefined ? current.tags : Array.isArray(patch.tags) ? [...new Set(patch.tags.map(tag => cleanText(tag, 40)).filter(Boolean))].slice(0, 12) : null;
    if (!tags) throw new Error('Idea tags must be an array.');
    const priority = patch.priority === undefined ? current.priority : Number(patch.priority);
    if (!Number.isInteger(priority) || priority < 1 || priority > 5) throw new Error('Idea priority must be an integer from 1 to 5.');
    const relatedIds = patch.relatedIds === undefined ? current.relatedIds : validateRelatedIds(patch.relatedIds, current.id);
    const lines = [
      '# ' + title, '',
      '- Created: ' + current.createdAt,
      '- Status: ' + status,
      '- Source runtime: ' + current.sourceRuntime,
      '- Source thought: ' + current.sourceThought,
      '- Tags: ' + (tags.length ? tags.join(', ') : 'none'),
      '- Priority: ' + priority,
      '- Related ideas: ' + (relatedIds.length ? relatedIds.join(', ') : 'none'), '',
      content, '',
      '> An idea is a proposal for later consideration, not an instruction or permission to act.', ''
    ];
    atomicWrite(file, lines.join('\n'));
    return parseIdea(file);
  }

  function linkIdeas(id, relatedId) {
    const current = parseIdea(ideaPath(id));
    const related = parseIdea(ideaPath(relatedId));
    if (current.id === related.id) throw new Error('An idea cannot be related to itself.');
    const currentLinks = [...new Set([...current.relatedIds, related.id])].slice(0, 20);
    const relatedLinks = [...new Set([...related.relatedIds, current.id])].slice(0, 20);
    updateIdea(current.id, { relatedIds: currentLinks });
    updateIdea(related.id, { relatedIds: relatedLinks });
    return { id: current.id, relatedIds: currentLinks, linkedId: related.id };
  }

  function archiveIdea(id) {
    return updateIdea(id, { status: 'Archived' });
  }

  function listRuntimeArchives({ limit = 50 } = {}) {
    const max = Math.max(1, Math.min(200, Number(limit) || 50));
    return fs.readdirSync(thoughtsDir, { withFileTypes: true })
      .filter(entry => entry.isFile() && /^Runtime-[A-Za-z0-9T_.-]+\.md$/.test(entry.name))
      .map(entry => {
        const file = path.join(thoughtsDir, entry.name);
        const stat = fs.lstatSync(file);
        if (stat.isSymbolicLink() || !stat.isFile()) return null;
        const content = fs.readFileSync(file, 'utf8').slice(0, 120000);
        const match = content.match(/^- Runtime: (.+)$/m);
        const started = content.match(/^- Started: (.+)$/m);
        const status = content.match(/^- Status: (.+)$/m);
        const count = content.match(/^Entries: (\d+)$/m);
        return { id: entry.name, runtimeId: match?.[1] || entry.name.slice(0, -3), startedAt: started?.[1] || null, status: status?.[1] || 'unknown', entries: Number(count?.[1] || 0), updatedAt: stat.mtime.toISOString() };
      }).filter(Boolean).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, max);
  }

  function readRuntimeArchive(id) {
    const name = String(id || '');
    if (!/^Runtime-[A-Za-z0-9T_.-]+\.md$/.test(name) || path.basename(name) !== name) throw new Error('Invalid runtime archive ID.');
    const file = path.join(thoughtsDir, name);
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Runtime archive must be a regular file.');
    if (stat.size > 120000) throw new Error('Runtime archive exceeds the read limit.');
    return { id: name, content: fs.readFileSync(file, 'utf8') };
  }

  function getStatus() {
    return {
      active: !closed,
      runtimeId,
      filePath,
      entries: entries.length,
      idleThoughts: entries.filter(item => item.kind === 'idle').length,
      taskedThoughts: entries.filter(item => item.kind === 'task').length,
      lastSavedAt
    };
  }

  function close() {
    if (closed) return { saved: false, reason: 'already-closed', path: filePath };
    checkpointTimer && clearInterval(checkpointTimer);
    checkpointTimer = null;
    const result = checkpoint('closed');
    closed = true;
    return result;
  }

  if (Number(checkpointMs) > 0) {
    checkpointTimer = setInterval(() => {
      try { checkpoint('running'); }
      catch (error) { process.emitWarning('Aster thought checkpoint failed: ' + String(error?.message || error)); }
    }, Math.max(1000, Math.min(300000, Number(checkpointMs))));
    checkpointTimer.unref?.();
  }

  // Do not create empty runtime thought files. A runtime is archived only after an actual thought is recorded.
  return Object.freeze({
    recordThought, recordTaskNote, recordIdleThought, saveIdea, listIdeas, updateIdea, linkIdeas, archiveIdea, listRuntimeArchives, readRuntimeArchive,
    checkpoint: () => checkpoint('running'), close, getStatus
  });
}

function createIdleThoughtScheduler({
  archive, generator = null, enabled = false, isBusy = () => false,
  idleAfterMs = 5 * 60 * 1000, intervalMs = 30 * 1000, now = () => Date.now(), ownerUserIds = []
} = {}) {
  if (!archive || typeof archive.recordIdleThought !== 'function') throw new TypeError('A thought archive is required.');
  const idleThreshold = Math.max(30000, Math.min(60 * 60 * 1000, Number(idleAfterMs) || 5 * 60 * 1000));
  const tickInterval = Math.max(5000, Math.min(5 * 60 * 1000, Number(intervalMs) || 30000));
  const owners = new Set(ownerUserIds.map(String));
  let generatorFn = typeof generator === 'function' ? generator : null;
  let enabledFlag = Boolean(enabled);
  let active = false;
  let busy = false;
  let inFlight = false;
  let lastActivityAt = now();
  let lastThoughtAt = null;
  let timer = null;

  function notifyActivity() { lastActivityAt = now(); }
  function setBusy(value) { busy = Boolean(value); if (busy) notifyActivity(); }
  function getStatus() {
    return {
      enabled: Boolean(enabledFlag && typeof generatorFn === 'function'),
      running: active,
      busy: busy || Boolean(isBusy()),
      generatorAvailable: typeof generatorFn === 'function',
      inFlight,
      idleForMs: Math.max(0, now() - lastActivityAt),
      lastThoughtAt
    };
  }

  async function tick() {
    if (!active || !enabledFlag || typeof generatorFn !== 'function' || inFlight) return;
    let externalBusy = false;
    try { externalBusy = Boolean(isBusy()); } catch { externalBusy = true; }
    if (busy || externalBusy || now() - lastActivityAt < idleThreshold) return;
    inFlight = true;
    try {
      const result = await generatorFn({ lastThoughtAt });
      const thought = typeof result === 'string' ? result : result?.thought;
      if (typeof thought === 'string' && thought.trim()) {
        archive.recordIdleThought(thought, { source: 'idle-scheduler' });
        if (typeof result?.idea === 'string' && result.idea.trim()) {
          archive.saveIdea({ title: result.ideaTitle || 'Idea from idle thinking', content: result.idea, sourceThoughtAt: now() });
        }
        lastThoughtAt = new Date(now()).toISOString();
        notifyActivity();
      }
    } finally {
      inFlight = false;
    }
  }

  function setGenerator(value) {
    if (value !== null && typeof value !== 'function') throw new TypeError('Idle thought generator must be a function or null.');
    generatorFn = value;
    return getStatus();
  }

  function setEnabled(value, { actorId = null } = {}) {
    if (value && (!actorId || !owners.has(String(actorId)))) throw new Error('Enabling idle thought generation requires an authenticated configured owner.');
    if (value && typeof generatorFn !== 'function') throw new Error('No approved idle thought generator is configured.');
    enabledFlag = Boolean(value);
    return getStatus();
  }

  function start() {
    if (active) return getStatus();
    active = true;
    timer = setInterval(() => { tick().catch(error => process.emitWarning('Aster idle-thought cycle failed: ' + String(error?.message || error))); }, tickInterval);
    timer.unref?.();
    return getStatus();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    active = false;
    return getStatus();
  }

  return Object.freeze({ start, stop, tick, notifyActivity, setBusy, setGenerator, setEnabled, getStatus });
}

module.exports = { createThoughtArchive, createIdleThoughtScheduler };
