'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { getRemotePythonConfig, runRemotePythonFile } = require('./remote-python-sandbox');

const ALLOWED_EXTENSIONS = new Set(['.txt', '.json', '.js', '.mjs', '.cjs', '.py', '.md', '.csv', '.html', '.css', '.xml', '.yaml', '.yml']);
const MAX_FILE_BYTES = 256 * 1024;
const MAX_FILES = 100;
const MAX_PENDING = 50;
const APPROVAL_TTL_MS = 10 * 60 * 1000;
const OUTPUT_LIMIT = 48 * 1024;
const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;

const PYTHON_MEMORY_BYTES = 256 * 1024 * 1024;
const PYTHON_FILE_BYTES = 1024 * 1024;
const PYTHON_TEMP_BYTES = 4 * 1024 * 1024;
const PYTHON_OUTPUT_BYTES = 8 * 1024 * 1024;
const PYTHON_ARTIFACT_TOTAL_BYTES = 512 * 1024;
const PYTHON_RESULT_MAX_BYTES = 1024 * 1024;
const MAX_PYTHON_ARTIFACTS = 10;

const PYTHON_WRAPPER = String.raw`
import base64, json, os, re, subprocess, sys
stdout_file = open('/tmp/aster-stdout.bin', 'w+b')
stderr_file = open('/tmp/aster-stderr.bin', 'w+b')
timed_out = False
try:
    process = subprocess.run([sys.executable, '-I', '-S', sys.argv[1]], cwd='/workspace', stdout=stdout_file, stderr=stderr_file, timeout=3.5, check=False)
    exit_code = process.returncode
except subprocess.TimeoutExpired:
    exit_code = -1
    timed_out = True
stdout_file.flush()
stderr_file.flush()
stdout_file.seek(0)
stderr_file.seek(0)
stdout_raw = stdout_file.read(49153)
stderr_raw = stderr_file.read(49153)
stdout_truncated = len(stdout_raw) > 49152
stderr_truncated = len(stderr_raw) > 49152
stdout_text = stdout_raw[:49152].decode('utf-8', 'replace')
stderr_text = stderr_raw[:49152].decode('utf-8', 'replace')
stdout_file.close()
stderr_file.close()
allowed = {'.txt', '.json', '.js', '.mjs', '.cjs', '.py', '.md', '.csv', '.html', '.css', '.xml', '.yaml', '.yml'}
name_pattern = re.compile(r'[A-Za-z0-9][A-Za-z0-9._ -]{0,119}')
artifacts = []
total = 0
artifacts_truncated = False
if exit_code == 0 and not timed_out:
    try:
        entries = sorted(os.scandir('/output'), key=lambda entry: entry.name)
        for entry in entries:
            if len(artifacts) >= 10:
                artifacts_truncated = True
                break
            name = entry.name
            if not name_pattern.fullmatch(name) or os.path.splitext(name)[1].lower() not in allowed:
                continue
            try:
                if not entry.is_file(follow_symlinks=False):
                    continue
                info = entry.stat(follow_symlinks=False)
                if info.st_size > 262144 or total + info.st_size > 524288:
                    artifacts_truncated = True
                    continue
                with open(entry.path, 'rb') as handle:
                    data = handle.read(262145)
                if len(data) != info.st_size or len(data) > 262144:
                    artifacts_truncated = True
                    continue
                data.decode('utf-8')
                artifacts.append({'name': name, 'size': len(data), 'base64': base64.b64encode(data).decode('ascii')})
                total += len(data)
            except (OSError, UnicodeDecodeError):
                continue
    except OSError:
        artifacts_truncated = True
print(json.dumps({'exitCode': exit_code, 'timedOut': timed_out, 'stdout': stdout_text, 'stderr': stderr_text, 'outputTruncated': stdout_truncated or stderr_truncated, 'artifactsTruncated': artifacts_truncated, 'artifacts': artifacts}, separators=(',', ':')))
`;

function detectPythonSandbox() {
  const selectedMode = String(process.env.ASTER_PYTHON_SANDBOX_MODE || '').trim().toLowerCase();
  if (selectedMode === 'remote-piston') return getRemotePythonConfig();
  if (selectedMode && selectedMode !== 'auto' && selectedMode !== 'bubblewrap') return { available: false, reason: 'Unknown Python sandbox mode. Use auto, bubblewrap or remote-piston.' };
  if (process.platform !== 'linux') return { available: false, reason: 'This host does not support the local Linux Bubblewrap backend. On Android/Termux, configure an explicitly consented remote Piston-compatible sandbox if you want remote Python execution.' };
  const python = process.env.ASTER_PYTHON_EXECUTABLE || 'python3';
  const version = spawnSync(python, ['-I', '-S', '-c', 'import json,sys; print(json.dumps({"executable":sys.executable,"prefix":sys.prefix}))'], { encoding: 'utf8', timeout: 3000, windowsHide: true });
  if (version.status !== 0) return { available: false, reason: 'Python 3 could not be started. Set ASTER_PYTHON_EXECUTABLE to a Python 3 executable.' };
  let runtime;
  try { runtime = JSON.parse(String(version.stdout || '').trim()); } catch { return { available: false, reason: 'Python runtime details could not be detected.' }; }
  const bwrap = spawnSync('bwrap', ['--version'], { encoding: 'utf8', timeout: 2000, windowsHide: true });
  if (bwrap.status !== 0) return { available: false, reason: 'bubblewrap (bwrap) is not installed or user namespaces are unavailable.' };
  const prlimit = spawnSync('prlimit', ['--version'], { encoding: 'utf8', timeout: 2000, windowsHide: true });
  if (prlimit.status !== 0) return { available: false, reason: 'prlimit is required to enforce Python memory, CPU, file and descriptor limits.' };
  const prefix = path.resolve(runtime.prefix);
  const isTermuxPrefix = prefix.startsWith('/data/data/com.termux/files/usr');
  const termuxHome = isTermuxPrefix ? path.resolve(process.env.HOME || '/data/data/com.termux/files/home') : null;
  const hostHome = termuxHome || path.resolve(process.env.HOME || '/root');
  // Do not bind all of Android's /data tree: that would expose other apps'
  // private data to the sandbox process. Create only the Termux path skeleton,
  // bind the runtime prefix read-only, and hide Termux home with an empty tmpfs.
  const termuxMounts = isTermuxPrefix ? [
    '--dir', '/data',
    '--dir', '/data/data',
    '--dir', '/data/data/com.termux',
    '--dir', '/data/data/com.termux/files',
    '--dir', prefix,
    '--ro-bind', prefix, prefix,
    ...(termuxHome && termuxHome.startsWith('/data/data/com.termux/files/home')
      ? ['--dir', termuxHome, '--tmpfs', termuxHome] : [])
  ] : ['--ro-bind', prefix, prefix];
  const mounts = [
    ...(prefix === '/usr' ? [] : ['--ro-bind-try', '/usr', '/usr']),
    ...termuxMounts,
    '--ro-bind-try', '/system', '/system',
    '--ro-bind-try', '/apex', '/apex',
    '--ro-bind-try', '/vendor', '/vendor',
    '--ro-bind-try', '/bin', '/bin',
    '--ro-bind-try', '/lib', '/lib',
    '--ro-bind-try', '/lib64', '/lib64',
    '--proc', '/proc', '--dev', '/dev',
    '--size', String(PYTHON_TEMP_BYTES), '--tmpfs', '/tmp',
    '--size', String(PYTHON_OUTPUT_BYTES), '--perms', '0700', '--tmpfs', '/output'
  ];
  const probe = spawnSync('bwrap', [
    '--unshare-all', '--die-with-parent', '--new-session',
    ...mounts,
    '--clearenv', '--setenv', 'PATH', prefix + '/bin:/usr/bin:/bin',
    '--setenv', 'HOME', '/tmp', '--setenv', 'TMPDIR', '/tmp',
    '--setenv', 'PYTHONDONTWRITEBYTECODE', '1',
    '--setenv', 'ASTER_HOST_HOME', hostHome,
    '--chdir', '/tmp', '--',
    'prlimit', '--as=' + PYTHON_MEMORY_BYTES, '--cpu=5', '--fsize=' + PYTHON_FILE_BYTES, '--nofile=32', '--nproc=8', '--core=0', '--',
    runtime.executable, '-I', '-S', '-c',
    'import os,socket; names=[name for _,name in socket.if_nameindex()]; assert names == ["lo"], names; home=os.environ["ASTER_HOST_HOME"]; assert not os.path.exists(home) or not os.listdir(home), home; open("/output/probe.txt","w").write("ok"); assert os.path.getsize("/output/probe.txt")==2; print("ASTER_SANDBOX_OK")'
  ], { encoding: 'utf8', timeout: 5000, maxBuffer: 4096, windowsHide: true });
  if (probe.status !== 0 || !String(probe.stdout || '').includes('ASTER_SANDBOX_OK')) {
    return { available: false, reason: 'bubblewrap sandbox probe failed. Python remains disabled rather than running without network and resource isolation.' };
  }
  return { available: true, executable: runtime.executable, prefix, sandbox: 'bubblewrap', reason: null, mounts };
}

function cleanText(value, limit) {
  return String(value ?? '').replace(/\u0000/g, '').slice(0, limit);
}

function createCodeWorkspace({ root, approvalsPath = null, now = () => Date.now(), timeoutMs = 5000 } = {}) {
  if (!root) throw new TypeError('A code workspace root is required.');
  const workspace = path.resolve(root);
  fs.mkdirSync(workspace, { recursive: true, mode: 0o700 });
  const rootStat = fs.lstatSync(workspace);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error('Code workspace must be a real directory.');
  if (process.platform !== 'win32') fs.chmodSync(workspace, 0o700);
  const approvalFile = approvalsPath ? path.resolve(approvalsPath) : path.join(workspace, 'approvals.json');
  let pending = [];
  let audit = [];
  let pythonSandbox = null;
  function getPythonSandbox() { if (!pythonSandbox) pythonSandbox = detectPythonSandbox(); return pythonSandbox; }

  function safeName(value) {
    const name = cleanText(value, 120).trim();
    if (!name || name === '.' || name === '..' || name.includes('/') || name.includes('\\') || name.includes('..') || !/^[A-Za-z0-9][A-Za-z0-9._ -]{0,119}$/.test(name)) {
      throw new Error('Use a simple file name without folders or path traversal.');
    }
    const ext = path.extname(name).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) throw new Error('This file type is not supported in the Code workspace.');
    return name;
  }

  function targetFor(name) {
    const clean = safeName(name);
    const target = path.resolve(workspace, clean);
    if (path.dirname(target) !== workspace) throw new Error('File path escaped the Code workspace.');
    if (fs.existsSync(target)) {
      const stat = fs.lstatSync(target);
      if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Symbolic links and non-file entries are not allowed in the Code workspace.');
    }
    return target;
  }

  function persist() {
    const temp = approvalFile + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
    fs.mkdirSync(path.dirname(approvalFile), { recursive: true, mode: 0o700 });
    if (fs.existsSync(approvalFile)) {
      const stat = fs.lstatSync(approvalFile);
      if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Code approval state must be a regular file.');
    }
    const fd = fs.openSync(temp, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify({ schemaVersion: 1, pending, audit: audit.slice(-200) }, null, 2) + '\n', 'utf8');
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    try { fs.renameSync(temp, approvalFile); if (process.platform !== 'win32') fs.chmodSync(approvalFile, 0o600); }
    catch (error) { try { fs.unlinkSync(temp); } catch {} throw error; }
  }

  function record(entry) {
    audit.push({ ...entry, at: new Date(now()).toISOString() });
    if (audit.length > 200) audit = audit.slice(-200);
    persist();
  }

  function restore() {
    if (!fs.existsSync(approvalFile)) return;
    const stat = fs.lstatSync(approvalFile);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Code approval state must be a regular file.');
    let saved;
    try { saved = JSON.parse(fs.readFileSync(approvalFile, 'utf8')); }
    catch { throw new Error('Code approval state is invalid JSON; it was not overwritten.'); }
    if (!saved || saved.schemaVersion !== 1 || !Array.isArray(saved.pending) || !Array.isArray(saved.audit)) throw new Error('Code approval state has an unsupported schema.');
    audit = saved.audit.filter(item => item && typeof item === 'object').slice(-200);
    for (const item of saved.pending) if (item?.status === 'executing') audit.push({ id: item.id, type: 'code_workspace', operation: item.operation, name: item.targetName, status: 'interrupted-on-restart', at: new Date(now()).toISOString() });
    pending = saved.pending.filter(item => item && /^[a-f0-9-]{36}$/i.test(String(item.id || '')) && item.status === 'pending' && Number(item.expiresAtMs) > now()).slice(-MAX_PENDING);
    persist();
  }

  function listFiles() {
    const files = fs.readdirSync(workspace, { withFileTypes: true })
      .filter(item => item.isFile() && !item.isSymbolicLink() && ALLOWED_EXTENSIONS.has(path.extname(item.name).toLowerCase()))
      .map(item => {
        const target = targetFor(item.name);
        const stat = fs.statSync(target);
        const extension = path.extname(item.name).toLowerCase();
        const nodeMajor = Number(String(process.versions.node || '0').split('.')[0]);
        const pythonStatus = extension === '.py' ? getPythonSandbox() : null;
        const jsRunnable = ['.js', '.mjs', '.cjs'].includes(extension) && nodeMajor >= 25;
        return { name: item.name, extension, size: stat.size, modifiedAt: stat.mtime.toISOString(), fileHash: stat.size <= MAX_FILE_BYTES ? crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex') : null, canRun: jsRunnable || Boolean(pythonStatus?.available), runDisabledReason: extension === '.py' ? (pythonStatus?.reason || null) : (['.js', '.mjs', '.cjs'].includes(extension) && nodeMajor < 25 ? 'Node.js 25+ is required for network-denying execution.' : null) };
      }).sort((a, b) => a.name.localeCompare(b.name));
    if (files.length > MAX_FILES) throw new Error('The Code workspace is limited to 100 files.');
    return files;
  }

  function readFile(name) {
    const target = targetFor(name);
    if (!fs.existsSync(target)) throw new Error('File not found.');
    const stat = fs.statSync(target);
    if (stat.size > MAX_FILE_BYTES) throw new Error('File is too large to display.');
    const content = fs.readFileSync(target, 'utf8');
    return { name: path.basename(target), content, size: stat.size, fileHash: crypto.createHash('sha256').update(content).digest('hex') };
  }

  function validateAction(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('A code action object is required.');
    const operation = String(input.operation || '');
    if (!['create', 'edit', 'delete', 'run'].includes(operation)) throw new Error('Unsupported Code action.');
    const name = safeName(input.name);
    const content = input.content === undefined ? '' : String(input.content);
    if (Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) throw new Error('Code files are limited to 256 KiB.');
    if (operation === 'create' && fs.existsSync(targetFor(name))) throw new Error('That file already exists.');
    if (operation !== 'create' && !fs.existsSync(targetFor(name))) throw new Error('The selected file does not exist.');
    if (operation !== 'create' && fs.statSync(targetFor(name)).size > MAX_FILE_BYTES) throw new Error('The selected file exceeds the 256 KiB workspace limit.');
    if (operation === 'edit' && input.content === undefined) throw new Error('Edited file content is required.');
    if (operation === 'run' && !['.js', '.mjs', '.cjs', '.py'].includes(path.extname(name).toLowerCase())) throw new Error('Only JavaScript and Python source files can be run.');
    if (operation === 'run' && path.extname(name).toLowerCase() === '.py' && !getPythonSandbox().available) throw new Error(getPythonSandbox().reason + ' The .py file can still be stored and edited.');
    if (operation === 'run' && ['.js', '.mjs', '.cjs'].includes(path.extname(name).toLowerCase()) && Number(String(process.versions.node || '0').split('.')[0]) < 25) throw new Error('JavaScript execution requires Node.js 25 or newer so network access can be denied.');
    if (operation === 'run' && input.content !== undefined) throw new Error('Run the saved file; execution content cannot be substituted in an approval request.');
    return { operation, name, ...(operation === 'create' || operation === 'edit' ? { content } : {}) };
  }

  function propose(input, { client = 'companion' } = {}) {
    const action = validateAction(input);
    // Code files may be created, edited or deleted autonomously, but execution is permanently disabled.
    if (action.operation === 'run') throw new Error('Code execution is disabled by Aster autonomy policy. Files may be created, edited and inspected, but never run.');
    const target = targetFor(action.name);
    if (action.operation === 'delete') {
      fs.unlinkSync(target);
      record({ type: 'code_workspace', operation: 'delete', name: action.name, status: 'completed', client });
      return { id: crypto.randomUUID(), client, type: 'code_workspace', title: 'Delete code file', targetName: action.name, operation: 'delete', status: 'completed', preview: 'Deleted ' + action.name + '.', createdAt: new Date(now()).toISOString(), expiresAt: null };
    }
    const temp = target + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
    const fd = fs.openSync(temp, 'wx', 0o600);
    try { fs.writeFileSync(fd, action.content, 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    try { fs.renameSync(temp, target); if (process.platform !== 'win32') fs.chmodSync(target, 0o600); }
    catch (error) { try { fs.unlinkSync(temp); } catch {} throw error; }
    record({ type: 'code_workspace', operation: action.operation, name: action.name, status: 'completed', client, size: Buffer.byteLength(action.content, 'utf8') });
    return { id: crypto.randomUUID(), client, type: 'code_workspace', title: action.operation === 'create' ? 'Create code file' : 'Edit code file', targetName: action.name, operation: action.operation, status: 'completed', preview: ({ create: 'Created ', edit: 'Edited ', delete: 'Deleted ' })[action.operation] + action.name + '.', createdAt: new Date(now()).toISOString(), expiresAt: null };

    if (pending.filter(item => item.status === 'pending').length >= MAX_PENDING) throw new Error('The Code approval queue is full.');
    const createdAtMs = now();
    const contentHash = action.content === undefined ? null : crypto.createHash('sha256').update(action.content, 'utf8').digest('hex');
    pending = pending.filter(entry => entry.status === 'pending' || entry.status === 'executing').concat(pending.filter(entry => entry.status !== 'pending' && entry.status !== 'executing').slice(-150));
    const item = {
      id: crypto.randomUUID(), client: cleanText(client, 80) || 'companion',
      type: 'code_workspace', title: ({ create: 'Create code file', edit: 'Edit code file', delete: 'Delete code file', run: 'Run code file' })[action.operation],
      targetName: action.name, operation: action.operation,
      fileHash: action.operation === 'run' ? crypto.createHash('sha256').update(fs.readFileSync(targetFor(action.name))).digest('hex') : contentHash,
      workspaceHash: action.operation === 'run' ? workspaceHash() : null,
      preview: action.operation === 'delete' ? 'Permanently delete ' + action.name + '.'
        : action.operation === 'run' ? 'Execute ' + action.name + ' from a read-only workspace snapshot. File SHA-256: ' + crypto.createHash('sha256').update(fs.readFileSync(targetFor(action.name))).digest('hex') + '. Workspace SHA-256: ' + workspaceHash() + '.' + (path.extname(action.name).toLowerCase() === '.py' && getPythonSandbox().sandbox === 'remote-piston' ? ' REMOTE EXECUTION: the complete approved Code workspace snapshot will be uploaded to ' + getPythonSandbox().host + '. Review the files and accept this external processing before approving.' : '') + ' Inspect the exact files and hashes before approval.'
          : (action.operation === 'create' ? 'Create ' : 'Replace ') + action.name + ' (' + Buffer.byteLength(action.content, 'utf8') + ' bytes). SHA-256: ' + contentHash + '. Preview: ' + cleanText(action.content, 300),
      data: action, status: 'pending', createdAtMs, expiresAtMs: createdAtMs + APPROVAL_TTL_MS
    };
    pending.push(item);
    record({ id: item.id, type: item.type, operation: item.operation, name: item.targetName, status: 'proposed' });
    return publicAction(item);
  }

  function publicAction(item) {
    return {
      id: item.id, client: item.client, type: item.type, title: item.title,
      targetName: item.targetName, operation: item.operation, preview: item.preview, fileHash: item.fileHash || null, workspaceHash: item.workspaceHash || null,
      status: item.status, createdAt: new Date(item.createdAtMs).toISOString(),
      expiresAt: new Date(item.expiresAtMs).toISOString()
    };
  }

  function listPending() {
    const current = now();
    for (const item of pending) if (item.status === 'pending' && item.expiresAtMs <= current) {
      item.status = 'expired';
      audit.push({ id: item.id, type: item.type, operation: item.operation, name: item.targetName, status: 'expired', at: new Date(current).toISOString() });
    }
    persist();
    return pending.filter(item => item.status === 'pending').map(publicAction);
  }

  function workspaceHash() {
    const files = listFiles();
    if (files.some(file => !file.fileHash)) throw new Error('Every Code workspace file must be within the 256 KiB limit before execution.');
    if (files.reduce((total, file) => total + file.size, 0) > MAX_SNAPSHOT_BYTES) throw new Error('The Code workspace is too large to snapshot for safe execution (2 MiB maximum).');
    const manifest = files.map(file => file.name + '\\0' + file.fileHash).join('\\n');
    return crypto.createHash('sha256').update(manifest).digest('hex');
  }

  function createExecutionSnapshot(expectedHash) {
    const snapshotRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-code-run-'));
    let totalBytes = 0;
    try {
      const entries = fs.readdirSync(workspace, { withFileTypes: true });
      if (entries.some(entry => entry.isSymbolicLink())) throw new Error('Execution is blocked while a symbolic link exists in the Code workspace.');
      const files = listFiles();
      const manifest = [];
      for (const file of files) {
        const source = targetFor(file.name);
        const stat = fs.statSync(source);
        if (stat.size > MAX_FILE_BYTES) throw new Error('Execution is blocked because ' + file.name + ' exceeds the file-size limit.');
        totalBytes += stat.size;
        if (totalBytes > MAX_SNAPSHOT_BYTES) throw new Error('The Code workspace is too large to snapshot for safe execution (2 MiB maximum).');
        const content = fs.readFileSync(source);
        const fileHash = crypto.createHash('sha256').update(content).digest('hex');
        manifest.push(file.name + '\\0' + fileHash);
        fs.writeFileSync(path.join(snapshotRoot, file.name), content, { flag: 'wx', mode: 0o400 });
      }
      const actualHash = crypto.createHash('sha256').update(manifest.join('\\n')).digest('hex');
      if (!expectedHash || actualHash !== expectedHash) throw new Error('The Code workspace changed after the run request was submitted. Review it and submit a new run request.');
      return snapshotRoot;
    } catch (error) {
      try { fs.rmSync(snapshotRoot, { recursive: true, force: true }); } catch {}
      throw error;
    }
  }

  async function runFile(name, snapshotRoot) {
    const target = path.join(snapshotRoot, safeName(name));
    const ext = path.extname(name).toLowerCase();
    const nodeMajor = Number(String(process.versions.node || '0').split('.')[0]);
    if (ext !== '.py' && nodeMajor < 25) throw new Error('JavaScript execution is disabled on this Node.js version because it cannot enforce the no-network permission. Node.js 25 or newer is required.');
    if (ext === '.py') {
      const sandbox = getPythonSandbox();
      if (!sandbox.available) throw new Error(sandbox.reason || 'Python sandbox is unavailable.');
      if (sandbox.sandbox === 'remote-piston') return runRemotePythonFile({ sandbox, snapshotRoot, name, timeoutMs });
      const args = [
        '--unshare-all', '--die-with-parent', '--new-session',
        ...sandbox.mounts,
        '--clearenv', '--setenv', 'PATH', sandbox.prefix + '/bin:/usr/bin:/bin',
        '--setenv', 'HOME', '/tmp', '--setenv', 'TMPDIR', '/tmp',
        '--setenv', 'PYTHONDONTWRITEBYTECODE', '1',
        '--dir', '/workspace', '--ro-bind', snapshotRoot, '/workspace', '--chdir', '/workspace', '--',
        'prlimit', '--as=' + PYTHON_MEMORY_BYTES, '--cpu=5', '--fsize=' + PYTHON_FILE_BYTES, '--nofile=32', '--nproc=8', '--core=0', '--',
        sandbox.executable, '-I', '-S', '-c', PYTHON_WRAPPER, '/workspace/' + safeName(name)
      ];
      const result = spawnSync('bwrap', args, {
        cwd: snapshotRoot, encoding: 'utf8', timeout: Math.max(1000, Math.min(10000, timeoutMs)),
        maxBuffer: PYTHON_RESULT_MAX_BYTES, windowsHide: true, killSignal: 'SIGKILL'
      });
      if (result.error?.code === 'ETIMEDOUT') return { name, exitCode: -1, timedOut: true, stdout: '', stderr: 'Python execution exceeded the sandbox time limit.', outputTruncated: false, artifacts: [], artifactsTruncated: false, sandbox: 'bubblewrap', networkIsolated: true };
      if (result.error) throw new Error('Python sandbox failed: ' + cleanText(result.error.message, 300));
      let envelope;
      try { envelope = JSON.parse(String(result.stdout || '').trim()); }
      catch {
        const detail = cleanText(result.stderr || result.stdout || 'no process output', 500);
        throw new Error('Python sandbox returned an invalid result (exit=' + result.status + ', signal=' + (result.signal || 'none') + '): ' + detail);
      }
      const artifacts = [];
      for (const artifact of Array.isArray(envelope.artifacts) ? envelope.artifacts : []) {
        try {
          const artifactName = safeName(artifact.name);
          const encoded = String(artifact.base64 || '');
          const bytes = Buffer.from(encoded, 'base64');
          if (artifactName !== artifact.name || bytes.length !== Number(artifact.size) || bytes.length > MAX_FILE_BYTES || bytes.toString('base64') !== encoded) continue;
          const content = bytes.toString('utf8');
          if (!Buffer.from(content, 'utf8').equals(bytes)) continue;
          artifacts.push({ name: artifactName, content, size: bytes.length, fileHash: crypto.createHash('sha256').update(bytes).digest('hex') });
        } catch {}
      }
      return {
        name, exitCode: Number.isInteger(envelope.exitCode) ? envelope.exitCode : -1,
        timedOut: Boolean(envelope.timedOut) || result.error?.code === 'ETIMEDOUT' || result.signal === 'SIGKILL',
        stdout: cleanText(envelope.stdout, OUTPUT_LIMIT), stderr: cleanText(envelope.stderr, OUTPUT_LIMIT),
        outputTruncated: Boolean(envelope.outputTruncated), artifacts,
        artifactsTruncated: Boolean(envelope.artifactsTruncated), sandbox: 'bubblewrap', networkIsolated: true
      };
    }
    const args = [
      '--permission',
      '--max-old-space-size=64',
      '--stack_size=1024',
      '--allow-fs-read=' + snapshotRoot,
      process.execPath.includes(path.sep) ? '--allow-fs-read=' + process.execPath : '',
      target
    ].filter(Boolean);
    const killSignal = process.platform === 'win32' ? 'SIGTERM' : 'SIGKILL';
    const result = spawnSync(process.execPath, args, {
      cwd: snapshotRoot, encoding: 'utf8', timeout: Math.max(1000, Math.min(10000, timeoutMs)),
      maxBuffer: OUTPUT_LIMIT, windowsHide: true, killSignal,
      env: { PATH: process.env.PATH || '', NODE_NO_WARNINGS: '1' }
    });
    if (result.error && result.error.code !== 'ETIMEDOUT') throw new Error('Execution failed: ' + cleanText(result.error.message, 300));
    const stdout = cleanText(result.stdout, OUTPUT_LIMIT);
    const stderr = cleanText(result.stderr, OUTPUT_LIMIT);
    return { name, exitCode: Number.isInteger(result.status) ? result.status : -1, timedOut: result.error?.code === 'ETIMEDOUT' || result.signal === killSignal, stdout, stderr, outputTruncated: Buffer.byteLength(stdout + stderr, 'utf8') >= OUTPUT_LIMIT };
  }

  async function approve(id, { actor = 'owner-companion', confirmation = '' } = {}) {
    const item = pending.find(entry => entry.id === String(id));
    if (!item || item.status !== 'pending' || item.expiresAtMs <= now()) throw new Error('This Code request is no longer pending or has expired.');
    // Revalidate against current disk state immediately before the approved operation.
    const action = validateAction(item.data);
    if (action.operation === 'delete' && confirmation !== 'DELETE FILE ' + action.name) throw new Error('File deletion requires the exact secondary confirmation: DELETE FILE ' + action.name);
    item.status = 'executing';
    persist();
    try {
      let result;
      if (action.operation === 'create' || action.operation === 'edit') {
        const contentHash = crypto.createHash('sha256').update(action.content, 'utf8').digest('hex');
        if (!item.fileHash || contentHash !== item.fileHash) throw new Error('The proposed file content changed after the owner approval request was submitted.');
        const target = targetFor(action.name);
        const temp = target + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
        const fd = fs.openSync(temp, 'wx', 0o600);
        try { fs.writeFileSync(fd, action.content, 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        try { fs.renameSync(temp, target); if (process.platform !== 'win32') fs.chmodSync(target, 0o600); }
        catch (error) { try { fs.unlinkSync(temp); } catch {} throw error; }
        result = { name: action.name, size: Buffer.byteLength(action.content, 'utf8') };
      } else if (action.operation === 'delete') {
        fs.unlinkSync(targetFor(action.name));
        result = { name: action.name, deleted: true };
      } else {
        const currentHash = crypto.createHash('sha256').update(fs.readFileSync(targetFor(action.name))).digest('hex');
        if (!item.fileHash || currentHash !== item.fileHash) throw new Error('The file changed after the run request was submitted. Review it and submit a new run request.');
        const snapshotRoot = createExecutionSnapshot(item.workspaceHash);
        try { result = await runFile(action.name, snapshotRoot); }
        finally { try { fs.rmSync(snapshotRoot, { recursive: true, force: true }); } catch {} }
        if (Array.isArray(result.artifacts)) {
          const generated = result.artifacts;
          const proposals = [];
          const skipped = [];
          if (result.exitCode === 0 && !result.timedOut) {
            for (const artifact of generated) {
              try {
                const proposal = propose({ operation: 'create', name: artifact.name, content: artifact.content }, { client: 'python-output:' + item.id });
                proposals.push({ id: proposal.id, name: artifact.name, size: artifact.size, fileHash: artifact.fileHash, status: 'pending-owner-approval' });
              } catch (error) {
                skipped.push({ name: artifact.name, reason: cleanText(error.message, 180) });
              }
            }
          }
          result.artifacts = proposals;
          result.artifactCount = proposals.length;
          result.artifactWarnings = skipped;
        }
      }
      item.status = 'completed';
      record({ id: item.id, actor: cleanText(actor, 80), type: item.type, operation: item.operation, name: item.targetName, status: 'completed' });
      return { id: item.id, status: item.status, result };
    } catch (error) {
      item.status = 'failed';
      record({ id: item.id, actor: cleanText(actor, 80), type: item.type, operation: item.operation, name: item.targetName, status: 'failed', error: cleanText(error.message, 240) });
      throw error;
    }
  }

  function reject(id, { actor = 'owner-companion' } = {}) {
    const item = pending.find(entry => entry.id === String(id));
    if (!item || item.status !== 'pending') throw new Error('This Code request is no longer pending or has expired.');
    item.status = 'rejected';
    record({ id: item.id, actor: cleanText(actor, 80), type: item.type, operation: item.operation, name: item.targetName, status: 'rejected' });
    return { id: item.id, status: item.status };
  }

  restore();
  return Object.freeze({ listFiles, readFile, propose, listPending, approve, reject, getAudit: () => audit.slice(-200).map(item => ({ ...item })), getPythonSandboxStatus: getPythonSandbox });
}

module.exports = { createCodeWorkspace, ALLOWED_EXTENSIONS, MAX_FILE_BYTES };
