'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ALLOWED_EXTENSIONS = new Set(['.txt', '.json', '.js', '.mjs', '.cjs', '.py', '.md', '.csv', '.html', '.css', '.xml', '.yaml', '.yml']);
const MAX_FILE_BYTES = 256 * 1024;
const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;
const MAX_ARTIFACTS = 10;
const MAX_ARTIFACT_BYTES = 256 * 1024;
const MAX_ARTIFACT_TOTAL_BYTES = 512 * 1024;
const OUTPUT_LIMIT = 48 * 1024;
const RESPONSE_LIMIT = 2 * 1024 * 1024;

function getRemotePythonConfig(env = process.env) {
  if (String(env.ASTER_PYTHON_SANDBOX_MODE || '').trim().toLowerCase() !== 'remote-piston') return null;
  if (String(env.ASTER_PYTHON_REMOTE_CONSENT || '').trim().toLowerCase() !== 'true') {
    return { available: false, reason: 'Remote Python is selected but disabled: set ASTER_PYTHON_REMOTE_CONSENT=true only after accepting that Code workspace files are uploaded to the configured execution service.' };
  }
  const raw = String(env.ASTER_PYTHON_REMOTE_URL || '').trim();
  if (!raw) return { available: false, reason: 'Remote Python is selected but ASTER_PYTHON_REMOTE_URL is not configured.' };
  let endpoint;
  try {
    endpoint = new URL(raw);
    if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error('URL credentials, query strings and fragments are not accepted.');
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname);
    if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && loopback)) throw new Error('Use HTTPS for remote endpoints; HTTP is allowed only for localhost.');
    endpoint.pathname = endpoint.pathname.replace(/\/+$/, '');
    if (!endpoint.pathname || endpoint.pathname.endsWith('/execute') || endpoint.pathname.endsWith('/runtimes')) throw new Error('Set the Piston API base path, not an individual endpoint.');
  } catch (error) {
    return { available: false, reason: 'Remote Python endpoint is invalid: ' + String(error.message || error).slice(0, 180) };
  }
  return {
    available: true,
    sandbox: 'remote-piston',
    endpoint: endpoint.toString().replace(/\/$/, ''),
    host: endpoint.host,
    apiKey: String(env.ASTER_PYTHON_REMOTE_API_KEY || '').trim() || null,
    reason: null,
    externalProcessing: true,
    networkIsolation: 'provider-managed; not independently verified by Aster'
  };
}

function createRunnerSource(targetName, marker) {
  return [
    'import base64, contextlib, io, json, os, pathlib, runpy, sys, traceback',
    'target = ' + JSON.stringify(targetName),
    'marker = ' + JSON.stringify(marker),
    'out_dir = pathlib.Path("output").resolve()',
    'out_dir.mkdir(exist_ok=True)',
    'os.environ["ASTER_OUTPUT_DIR"] = str(out_dir.resolve())',
    'try:',
    '    pathlib.Path("/output").symlink_to(out_dir.resolve(), target_is_directory=True)',
    'except OSError:',
    '    pass',
    'saved_stdout, saved_stderr = sys.stdout, sys.stderr',
    'captured_stdout, captured_stderr = io.StringIO(), io.StringIO()',
    'exit_code = 0',
    'try:',
    '    with contextlib.redirect_stdout(captured_stdout), contextlib.redirect_stderr(captured_stderr):',
    '        runpy.run_path(target, run_name="__main__")',
    'except SystemExit as error:',
    '    if error.code is None: exit_code = 0',
    '    elif isinstance(error.code, int): exit_code = error.code',
    '    else: exit_code = 1; captured_stderr.write(str(error.code) + "\\n")',
    'except BaseException:',
    '    exit_code = 1',
    '    traceback.print_exc(file=captured_stderr)',
    'allowed = ' + JSON.stringify([...ALLOWED_EXTENSIONS]),
    'artifacts, total, truncated = [], 0, False',
    'try:',
    '    for item in sorted(out_dir.iterdir(), key=lambda entry: entry.name):',
    '        if len(artifacts) >= ' + String(MAX_ARTIFACTS) + ': truncated = True; break',
    '        if item.is_symlink() or not item.is_file() or item.suffix.lower() not in allowed: continue',
    '        if not item.name or item.name in (".", "..") or "/" in item.name or "\\\\" in item.name: continue',
    '        info = item.stat(follow_symlinks=False)',
    '        if info.st_size > ' + String(MAX_ARTIFACT_BYTES) + ' or total + info.st_size > ' + String(MAX_ARTIFACT_TOTAL_BYTES) + ': truncated = True; continue',
    '        with item.open("rb") as handle: data = handle.read(' + String(MAX_ARTIFACT_BYTES + 1) + ')',
    '        if len(data) != info.st_size or len(data) > ' + String(MAX_ARTIFACT_BYTES) + ': truncated = True; continue',
    '        try: data.decode("utf-8")',
    '        except UnicodeDecodeError: continue',
    '        artifacts.append({"name": item.name, "size": len(data), "base64": base64.b64encode(data).decode("ascii")})',
    '        total += len(data)',
    'except OSError:',
    '    truncated = True',
    'stdout_text = captured_stdout.getvalue()',
    'stderr_text = captured_stderr.getvalue()',
    'output_truncated = len(stdout_text.encode("utf-8")) > ' + String(OUTPUT_LIMIT) + ' or len(stderr_text.encode("utf-8")) > ' + String(OUTPUT_LIMIT),
    'payload = {"exitCode": exit_code, "stdout": stdout_text[:' + String(OUTPUT_LIMIT) + '], "stderr": stderr_text[:' + String(OUTPUT_LIMIT) + '], "outputTruncated": output_truncated, "artifactsTruncated": truncated, "artifacts": artifacts}',
    'saved_stdout.write(marker + json.dumps(payload, separators=(",", ":")) + "\\n")',
    'saved_stdout.flush()',
    ''
  ].join('\n');
}

async function readResponseText(response) {
  if (!response.body?.getReader) {
    const raw = await response.text();
    if (Buffer.byteLength(raw, 'utf8') > RESPONSE_LIMIT) throw new Error('Remote Python response exceeded the 2 MiB safety limit.');
    return raw;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > RESPONSE_LIMIT) {
        await reader.cancel().catch(() => {});
        throw new Error('Remote Python response exceeded the 2 MiB safety limit.');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  return Buffer.concat(chunks, total).toString('utf8');
}

async function requestJson(fetchImpl, url, options = {}) {
  const response = await fetchImpl(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) });
  const raw = await readResponseText(response);
  let data;
  try { data = JSON.parse(raw); } catch { data = null; }
  if (!response.ok) {
    const message = data && typeof data.message === 'string' ? data.message.slice(0, 240) : 'HTTP ' + response.status;
    throw new Error('Remote Python service rejected the request: ' + message);
  }
  if (!data) throw new Error('Remote Python service returned invalid JSON.');
  return data;
}

function decodeArtifacts(items) {
  const artifacts = [];
  let total = 0;
  for (const item of Array.isArray(items) ? items : []) {
    try {
      const name = String(item.name || '');
      const extension = path.extname(name).toLowerCase();
      if (!/^[A-Za-z0-9][A-Za-z0-9._ -]{0,119}$/.test(name) || name.includes('..') || !ALLOWED_EXTENSIONS.has(extension)) continue;
      const encoded = String(item.base64 || '');
      const bytes = Buffer.from(encoded, 'base64');
      if (bytes.length !== Number(item.size) || bytes.length > MAX_ARTIFACT_BYTES || total + bytes.length > MAX_ARTIFACT_TOTAL_BYTES || bytes.toString('base64') !== encoded) continue;
      const content = bytes.toString('utf8');
      if (!Buffer.from(content, 'utf8').equals(bytes)) continue;
      artifacts.push({ name, content, size: bytes.length, fileHash: crypto.createHash('sha256').update(bytes).digest('hex') });
      total += bytes.length;
      if (artifacts.length >= MAX_ARTIFACTS) break;
    } catch {}
  }
  return artifacts;
}

async function runRemotePythonFile({ sandbox, snapshotRoot, name, fetchImpl = globalThis.fetch, timeoutMs = 5000 } = {}) {
  if (!sandbox?.available || sandbox.sandbox !== 'remote-piston') throw new Error('Remote Python sandbox is not configured.');
  if (typeof fetchImpl !== 'function') throw new Error('This Node.js runtime does not provide fetch for remote Python execution.');
  const entries = fs.readdirSync(snapshotRoot, { withFileTypes: true }).filter(entry => entry.isFile() && !entry.isSymbolicLink()).sort((a, b) => a.name.localeCompare(b.name));
  const files = [];
  let total = 0;
  for (const entry of entries) {
    const content = fs.readFileSync(path.join(snapshotRoot, entry.name));
    if (content.length > MAX_FILE_BYTES) throw new Error('Remote Python snapshot contains a file over the 256 KiB limit.');
    total += content.length;
    if (total > MAX_SNAPSHOT_BYTES) throw new Error('Remote Python snapshot exceeds the 2 MiB limit.');
    files.push({ name: entry.name, content: content.toString('utf8') });
  }
  if (!files.some(file => file.name === name)) throw new Error('The approved Python source file is missing from the execution snapshot.');
  const nonce = crypto.randomBytes(16).toString('hex');
  const marker = '__ASTER_REMOTE_RESULT_' + nonce + '__';
  const runnerName = '__aster_runner_' + nonce + '.py';
  const bodyFiles = [{ name: runnerName, content: createRunnerSource(name, marker) }, ...files];
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
  if (sandbox.apiKey) headers.Authorization = sandbox.apiKey;
  const runtimes = await requestJson(fetchImpl, sandbox.endpoint + '/runtimes', { method: 'GET', headers: { Accept: 'application/json', ...(sandbox.apiKey ? { Authorization: sandbox.apiKey } : {}) } });
  if (!Array.isArray(runtimes)) throw new Error('Remote Python service returned an invalid runtime catalogue.');
  const runtime = runtimes.find(item => String(item.language || '').toLowerCase() === 'python' || (Array.isArray(item.aliases) && item.aliases.some(alias => ['python', 'python3', 'py'].includes(String(alias).toLowerCase()))));
  if (!runtime || !runtime.version) throw new Error('The configured remote service does not advertise a Python runtime.');
  const response = await requestJson(fetchImpl, sandbox.endpoint + '/execute', {
    method: 'POST', headers,
    body: JSON.stringify({
      language: 'python', version: runtime.version, files: bodyFiles,
      stdin: '', args: [],
      compile_timeout: 3000, run_timeout: Math.max(1000, Math.min(10000, timeoutMs)),
      compile_memory_limit: 256 * 1024 * 1024, run_memory_limit: 256 * 1024 * 1024
    })
  });
  const run = response.run;
  if (!run || typeof run !== 'object') throw new Error('Remote Python service returned no run result.');
  const rawStdout = String(run.stdout || '');
  const markerIndex = rawStdout.indexOf(marker);
  if (markerIndex < 0) {
    const detail = String(run.stderr || run.output || 'The runner result marker was missing.').slice(0, 400);
    return { name, exitCode: Number.isInteger(run.code) ? run.code : -1, timedOut: Boolean(run.signal), stdout: rawStdout.slice(0, OUTPUT_LIMIT), stderr: detail, outputTruncated: rawStdout.length > OUTPUT_LIMIT, artifacts: [], artifactsTruncated: false, sandbox: 'remote-piston', externalProcessing: true, networkIsolation: sandbox.networkIsolation };
  }
  const payloadStart = markerIndex + marker.length;
  const lineEnd = rawStdout.indexOf('\n', payloadStart);
  if (lineEnd < 0) throw new Error('Remote Python service returned a malformed runner result.');
  let payload;
  try { payload = JSON.parse(rawStdout.slice(payloadStart, lineEnd)); }
  catch { throw new Error('Remote Python service returned a malformed runner result.'); }
  const wrapperExit = Number.isInteger(payload.exitCode) ? payload.exitCode : (Number.isInteger(run.code) ? run.code : -1);
  return {
    name, exitCode: wrapperExit, timedOut: Boolean(run.signal),
    stdout: String(payload.stdout || '').slice(0, OUTPUT_LIMIT),
    stderr: String(payload.stderr || run.stderr || '').slice(0, OUTPUT_LIMIT),
    outputTruncated: Boolean(payload.outputTruncated),
    artifacts: decodeArtifacts(payload.artifacts),
    artifactsTruncated: Boolean(payload.artifactsTruncated),
    sandbox: 'remote-piston',
    externalProcessing: true,
    networkIsolation: sandbox.networkIsolation
  };
}

module.exports = { getRemotePythonConfig, runRemotePythonFile, createRunnerSource };
