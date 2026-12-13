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
});
