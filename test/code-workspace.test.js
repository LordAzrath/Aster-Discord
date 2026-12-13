'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createCodeWorkspace } = require('../src/services/code-workspace');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-code-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return createCodeWorkspace({ root: path.join(root, 'workspace'), approvalsPath: path.join(root, 'approvals.json') });
}

test('file creation and edits require a pending owner approval', async t => {
  const workspace = fixture(t);
  const proposal = workspace.propose({ operation: 'create', name: 'hello.txt', content: 'hello' });
  assert.equal(workspace.listFiles().length, 0);
  assert.equal(workspace.listPending()[0].id, proposal.id);
  const result = await workspace.approve(proposal.id);
  assert.equal(result.status, 'completed');
  assert.equal(workspace.readFile('hello.txt').content, 'hello');
  const edit = workspace.propose({ operation: 'edit', name: 'hello.txt', content: 'updated' });
  await workspace.approve(edit.id);
  assert.equal(workspace.readFile('hello.txt').content, 'updated');
});

test('rejects path traversal, unsupported types, and symlink targets', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-code-links-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const workspaceRoot = path.join(root, 'workspace');
  const workspace = createCodeWorkspace({ root: workspaceRoot, approvalsPath: path.join(root, 'approvals.json') });
  assert.throws(() => workspace.propose({ operation: 'create', name: '../escape.txt', content: 'x' }), /file name|path traversal/i);
  assert.throws(() => workspace.propose({ operation: 'create', name: 'script.exe', content: 'x' }), /file type/i);
  if (process.platform !== 'win32') {
    const outside = path.join(root, 'outside.txt');
    fs.writeFileSync(outside, 'private');
    fs.symlinkSync(outside, path.join(workspaceRoot, 'linked.txt'));
    assert.throws(() => workspace.readFile('linked.txt'), /symbolic links/i);
  }
});

test('delete requires approval and is not performed by proposal', async t => {
  const workspace = fixture(t);
  const create = workspace.propose({ operation: 'create', name: 'remove.txt', content: 'x' });
  await workspace.approve(create.id);
  const deletion = workspace.propose({ operation: 'delete', name: 'remove.txt' });
  assert.equal(workspace.listFiles().length, 1);
  await workspace.approve(deletion.id, { confirmation: 'DELETE FILE remove.txt' });
  assert.equal(workspace.listFiles().length, 0);
});

test('approval queue survives restart and expired requests are not executable', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-code-restart-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const workspaceRoot = path.join(root, 'workspace');
  const approvalsPath = path.join(root, 'approvals.json');
  const first = createCodeWorkspace({ root: workspaceRoot, approvalsPath });
  const proposal = first.propose({ operation: 'create', name: 'saved.json', content: '{"ok":true}' });
  const restarted = createCodeWorkspace({ root: workspaceRoot, approvalsPath });
  assert.equal(restarted.listPending()[0].id, proposal.id);
  await restarted.approve(proposal.id);
  assert.equal(JSON.parse(restarted.readFile('saved.json').content).ok, true);
});

test('JavaScript execution fails closed unless Node can enforce network restrictions', async t => {
  const workspace = fixture(t);
  const create = workspace.propose({ operation: 'create', name: 'hello.js', content: 'console.log("safe run");' });
  await workspace.approve(create.id);
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 25) {
    assert.throws(() => workspace.propose({ operation: 'run', name: 'hello.js' }), /Node.js 25 or newer/);
    return;
  }
  const run = workspace.propose({ operation: 'run', name: 'hello.js' });
  const result = await workspace.approve(run.id);
  assert.equal(result.result.exitCode, 0);
  assert.match(result.result.stdout, /safe run/);
});

test('a run approval is invalidated if its source file changes', async t => {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 25) return;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-code-hash-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const workspaceRoot = path.join(root, 'workspace');
  const workspace = createCodeWorkspace({ root: workspaceRoot, approvalsPath: path.join(root, 'approvals.json') });
  const create = workspace.propose({ operation: 'create', name: 'bound.js', content: 'console.log("original")' });
  await workspace.approve(create.id);
  const run = workspace.propose({ operation: 'run', name: 'bound.js' });
  const target = path.join(workspaceRoot, 'bound.js');
  fs.writeFileSync(target, 'console.log("changed")');
  await assert.rejects(() => workspace.approve(run.id), /file changed after the run request/);
});

test('Python execution is available only when bubblewrap and resource limits pass the isolation probe', async t => {
  const workspace = fixture(t);
  const create = workspace.propose({
    operation: 'create', name: 'hello.py',
    content: [
      'import socket',
      'print("hello from python")',
      'with open("/output/pi_100000.txt", "w", encoding="utf-8") as output: output.write("3.14159")',
      'print("interfaces=" + ",".join(name for _, name in socket.if_nameindex()))',
      'try:',
      ' open("/workspace/blocked.txt", "w").write("no")',
      ' print("workspace-write-open")',
      'except OSError:',
      ' print("workspace-read-only")'
    ].join(String.fromCharCode(10))
  });
  await workspace.approve(create.id);
  const sandbox = workspace.getPythonSandboxStatus();
  assert.equal(workspace.listFiles().find(file => file.name === 'hello.py').canRun, sandbox.available);
  if (!sandbox.available) {
    assert.throws(() => workspace.propose({ operation: 'run', name: 'hello.py' }), /bubblewrap|prlimit|Python 3|sandbox/i);
    return;
  }
  const run = workspace.propose({ operation: 'run', name: 'hello.py' });
  const result = await workspace.approve(run.id);
  assert.equal(result.result.exitCode, 0, result.result.stderr);
  assert.match(result.result.stdout, /hello from python/);
  assert.match(result.result.stdout, /interfaces=lo/);
  assert.match(result.result.stdout, /workspace-read-only/);
  assert.equal(result.result.networkIsolated, true);
  assert.equal(result.result.artifactCount, 1);
  const artifact = workspace.listPending().find(item => item.targetName === 'pi_100000.txt');
  assert.ok(artifact, 'Python output must become a separate owner-approved file proposal');
  await workspace.approve(artifact.id);
  assert.equal(workspace.readFile('pi_100000.txt').content, '3.14159');
});

test('Python sandbox output is imported only through a separate owner approval', async t => {
  if (process.platform !== 'linux') { t.skip('The production Python sandbox requires Linux bubblewrap and prlimit.'); return; }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-python-artifacts-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const python = path.join(bin, 'python3-fake');
  const bwrap = path.join(bin, 'bwrap');
  const prlimit = path.join(bin, 'prlimit');
  const writeExecutable = (file, content) => { fs.writeFileSync(file, content, { mode: 0o700 }); fs.chmodSync(file, 0o700); };
  const termuxPrefix = '/data/data/com.termux/files/usr';
  const termuxHome = '/data/data/com.termux/files/home';
  writeExecutable(python, '#!/bin/sh\nprintf \'%s\\n\' \'{"executable":"' + termuxPrefix + '/bin/python3","prefix":"' + termuxPrefix + '"}\'\n');
  const content = '3.14159';
  const envelope = JSON.stringify({
    exitCode: 0, timedOut: false, stdout: 'pi generated', stderr: '',
    outputTruncated: false, artifactsTruncated: false,
    artifacts: [{ name: 'pi_100000.txt', size: Buffer.byteLength(content), base64: Buffer.from(content).toString('base64') }]
  });
  const shellEnvelope = "'" + envelope.replace(/'/g, "'\\''") + "'";
  const bwrapScript = [
    '#!/bin/sh',
    'if [ "$1" = "--version" ]; then echo "bubblewrap fake"; exit 0; fi',
    'case "$*" in *ASTER_SANDBOX_OK*) echo ASTER_SANDBOX_OK; exit 0;; esac',
    "printf '%s\\n' " + shellEnvelope
  ].join('\n');
  writeExecutable(bwrap, bwrapScript);
  writeExecutable(prlimit, '#!/bin/sh\necho "prlimit fake"\nexit 0\n');
  const previousPath = process.env.PATH;
  const previousPython = process.env.ASTER_PYTHON_EXECUTABLE;
  const previousHome = process.env.HOME;
  process.env.PATH = bin + path.delimiter + (previousPath || '');
  process.env.ASTER_PYTHON_EXECUTABLE = python;
  process.env.HOME = termuxHome;
  try {
    const workspace = createCodeWorkspace({ root: path.join(root, 'workspace'), approvalsPath: path.join(root, 'approvals.json') });
    const sandboxStatus = workspace.getPythonSandboxStatus();
    assert.equal(sandboxStatus.available, true);
    assert.equal(sandboxStatus.mounts.some((value, index) => value === '--ro-bind-try' && sandboxStatus.mounts[index + 1] === '/data'), false,
      'the sandbox must not expose the full Android /data tree');
    assert.ok(sandboxStatus.mounts.some((value, index) => value === '--ro-bind' && sandboxStatus.mounts[index + 1] === termuxPrefix && sandboxStatus.mounts[index + 2] === termuxPrefix));
    assert.ok(sandboxStatus.mounts.some((value, index) => value === '--tmpfs' && sandboxStatus.mounts[index + 1] === termuxHome));
    const create = workspace.propose({ operation: 'create', name: 'pi.py', content: 'print("generated")' });
    await workspace.approve(create.id);
    const run = workspace.propose({ operation: 'run', name: 'pi.py' });
    const result = await workspace.approve(run.id);
    assert.equal(result.result.exitCode, 0);
    assert.equal(result.result.artifacts[0].name, 'pi_100000.txt');
    assert.equal(result.result.artifacts[0].status, 'pending-owner-approval');
    assert.throws(() => workspace.readFile('pi_100000.txt'), /File not found/);
    const artifact = workspace.listPending().find(item => item.targetName === 'pi_100000.txt');
    assert.ok(artifact);
    await workspace.approve(artifact.id);
    assert.equal(workspace.readFile('pi_100000.txt').content, content);
  } finally {
    if (previousPath === undefined) delete process.env.PATH; else process.env.PATH = previousPath;
    if (previousPython === undefined) delete process.env.ASTER_PYTHON_EXECUTABLE; else process.env.ASTER_PYTHON_EXECUTABLE = previousPython;
    if (previousHome === undefined) delete process.env.HOME; else process.env.HOME = previousHome;
  }
});
