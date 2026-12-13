'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { getRemotePythonConfig, runRemotePythonFile, createRunnerSource } = require('../src/services/remote-python-sandbox');
const { createCodeWorkspace } = require('../src/services/code-workspace');

function response(data, status = 200) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(data) };
}

test('generated remote Python wrapper is syntactically valid when Python is installed', t => {
  const { spawnSync } = require('node:child_process');
  const result = spawnSync('python3', ['-c', 'import ast,sys; ast.parse(sys.stdin.read())'], {
    input: createRunnerSource('hello.py', '__ASTER_TEST_MARKER__'),
    encoding: 'utf8'
  });
  if (result.error?.code === 'ENOENT') { t.skip('python3 is not installed on this test host'); return; }
  assert.equal(result.status, 0, result.stderr || 'Generated Python wrapper did not parse.');
});

test('remote Python requires explicit mode, consent and a secure endpoint', () => {
  assert.equal(getRemotePythonConfig({}), null);
  assert.equal(getRemotePythonConfig({ ASTER_PYTHON_SANDBOX_MODE: 'remote-piston' }).available, false);
  assert.match(getRemotePythonConfig({
    ASTER_PYTHON_SANDBOX_MODE: 'remote-piston',
    ASTER_PYTHON_REMOTE_CONSENT: 'true'
  }).reason, /URL is not configured/);
  assert.match(getRemotePythonConfig({
    ASTER_PYTHON_SANDBOX_MODE: 'remote-piston',
    ASTER_PYTHON_REMOTE_CONSENT: 'true',
    ASTER_PYTHON_REMOTE_URL: 'http://example.com/api/v2/piston'
  }).reason, /Use HTTPS/);
  const config = getRemotePythonConfig({
    ASTER_PYTHON_SANDBOX_MODE: 'remote-piston',
    ASTER_PYTHON_REMOTE_CONSENT: 'true',
    ASTER_PYTHON_REMOTE_URL: 'https://runner.example/api/v2/piston',
    ASTER_PYTHON_REMOTE_API_KEY: 'test-secret'
  });
  assert.equal(config.available, true);
  assert.equal(config.sandbox, 'remote-piston');
  assert.equal(config.host, 'runner.example');
  assert.equal(config.apiKey, 'test-secret');
  assert.match(config.networkIsolation, /not independently verified/);
});

test('remote runner sends the approved snapshot and validates returned artifacts', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-remote-python-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'hello.py'), 'print("hello")');
  fs.writeFileSync(path.join(root, 'helper.py'), 'VALUE = 42');
  const sandbox = getRemotePythonConfig({
    ASTER_PYTHON_SANDBOX_MODE: 'remote-piston',
    ASTER_PYTHON_REMOTE_CONSENT: 'true',
    ASTER_PYTHON_REMOTE_URL: 'https://runner.example/api/v2/piston'
  });
  const calls = [];
  const artifact = Buffer.from('pi output', 'utf8');
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith('/runtimes')) return response([{ language: 'python', version: '3.13.0' }]);
    const body = JSON.parse(options.body);
    assert.equal(body.language, 'python');
    assert.equal(body.files[1].name, 'hello.py');
    assert.equal(body.files[2].name, 'helper.py');
    const runner = body.files[0].content;
    const marker = runner.match(/^marker = "([^"]+)"$/m)?.[1];
    assert.ok(marker);
    const payload = {
      exitCode: 0, stdout: 'hello from remote', stderr: '', outputTruncated: false,
      artifactsTruncated: false,
      artifacts: [{ name: 'pi.txt', size: artifact.length, base64: artifact.toString('base64') }]
    };
    return response({ run: { stdout: marker + JSON.stringify(payload) + '\n', stderr: '', code: 0, signal: null } });
  };
  const result = await runRemotePythonFile({ sandbox, snapshotRoot: root, name: 'hello.py', fetchImpl });
  assert.equal(calls.length, 2);
  assert.equal(result.exitCode, 0);
  assert.equal(result.stdout, 'hello from remote');
  assert.equal(result.sandbox, 'remote-piston');
  assert.equal(result.externalProcessing, true);
  assert.match(result.networkIsolation, /not independently verified/);
  assert.equal(result.artifacts.length, 1);
  assert.equal(result.artifacts[0].name, 'pi.txt');
  assert.equal(result.artifacts[0].content, 'pi output');
});

test('Code approval preview discloses remote upload and artifacts still need separate approval', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-remote-workspace-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const previous = {
    mode: process.env.ASTER_PYTHON_SANDBOX_MODE,
    consent: process.env.ASTER_PYTHON_REMOTE_CONSENT,
    url: process.env.ASTER_PYTHON_REMOTE_URL,
    fetch: globalThis.fetch
  };
  process.env.ASTER_PYTHON_SANDBOX_MODE = 'remote-piston';
  process.env.ASTER_PYTHON_REMOTE_CONSENT = 'true';
  process.env.ASTER_PYTHON_REMOTE_URL = 'https://runner.example/api/v2/piston';
  try {
    globalThis.fetch = async (url, options = {}) => {
      if (url.endsWith('/runtimes')) return response([{ language: 'python', version: '3.13.0' }]);
      const body = JSON.parse(options.body);
      const marker = body.files[0].content.match(/^marker = "([^"]+)"$/m)?.[1];
      const artifact = Buffer.from('approved later', 'utf8');
      return response({ run: { stdout: marker + JSON.stringify({
        exitCode: 0, stdout: 'remote ok', stderr: '', outputTruncated: false, artifactsTruncated: false,
        artifacts: [{ name: 'result.txt', size: artifact.length, base64: artifact.toString('base64') }]
      }) + '\n', stderr: '', code: 0, signal: null } });
    };
    const workspace = createCodeWorkspace({ root: path.join(root, 'workspace'), approvalsPath: path.join(root, 'approvals.json') });
    const create = workspace.propose({ operation: 'create', name: 'main.py', content: 'print("hello")' });
    await workspace.approve(create.id);
    assert.equal(workspace.listFiles().find(file => file.name === 'main.py').canRun, true);
    const run = workspace.propose({ operation: 'run', name: 'main.py' });
    assert.match(run.preview, /REMOTE EXECUTION/);
    assert.match(run.preview, /runner.example/);
    const result = await workspace.approve(run.id);
    assert.equal(result.result.sandbox, 'remote-piston');
    assert.equal(result.result.artifactCount, 1);
    assert.equal(result.result.externalProcessing, true);
    const artifactProposal = workspace.listPending().find(item => item.targetName === 'result.txt');
    assert.ok(artifactProposal);
    await workspace.approve(artifactProposal.id);
    assert.equal(workspace.readFile('result.txt').content, 'approved later');
  } finally {
    for (const [key, value] of Object.entries({
      ASTER_PYTHON_SANDBOX_MODE: previous.mode,
      ASTER_PYTHON_REMOTE_CONSENT: previous.consent,
      ASTER_PYTHON_REMOTE_URL: previous.url
    })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    globalThis.fetch = previous.fetch;
  }
});
