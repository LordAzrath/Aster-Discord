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

test('Code files are created, edited and deleted immediately without approval prompts', t => {
  const workspace = fixture(t);
  const created = workspace.propose({ operation: 'create', name: 'hello.txt', content: 'hello' });
  assert.equal(created.status, 'completed');
  assert.equal(workspace.readFile('hello.txt').content, 'hello');
  assert.equal(workspace.listPending().length, 0);

  const edited = workspace.propose({ operation: 'edit', name: 'hello.txt', content: 'updated' });
  assert.equal(edited.status, 'completed');
  assert.equal(workspace.readFile('hello.txt').content, 'updated');

  const deleted = workspace.propose({ operation: 'delete', name: 'hello.txt' });
  assert.equal(deleted.status, 'completed');
  assert.equal(workspace.listFiles().length, 0);
  assert.equal(workspace.listPending().length, 0);
});

test('Code execution is permanently disabled, including legacy approval paths', async t => {
  const workspace = fixture(t);
  assert.throws(() => workspace.propose({ operation: 'run', name: 'script.js' }), /Code execution is permanently disabled/);
  await assert.rejects(workspace.approve('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), /Code approvals are disabled/);
  assert.equal(typeof workspace.getPythonSandboxStatus().available, 'boolean');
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
