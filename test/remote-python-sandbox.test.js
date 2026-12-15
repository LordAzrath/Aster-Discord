'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getRemotePythonConfig, runRemotePythonFile, createRunnerSource } = require('../src/services/remote-python-sandbox');

test('remote Python execution stays disabled regardless of endpoint or consent configuration', () => {
  assert.equal(getRemotePythonConfig({}).available, false);
  const configured = getRemotePythonConfig({
    ASTER_PYTHON_SANDBOX_MODE: 'remote-piston',
    ASTER_PYTHON_REMOTE_CONSENT: 'true',
    ASTER_PYTHON_REMOTE_URL: 'https://runner.example/api/v2/piston',
    ASTER_PYTHON_REMOTE_API_KEY: 'must-not-be-used'
  });
  assert.equal(configured.available, false);
  assert.equal(configured.externalProcessing, false);
  assert.match(configured.reason, /permanently disabled/);
});

test('remote runner and wrapper APIs fail closed without making network requests', async () => {
  let calls = 0;
  await assert.rejects(() => runRemotePythonFile({
    sandbox: { available: true, sandbox: 'remote-piston' },
    snapshotRoot: '/tmp/unused',
    name: 'hello.py',
    fetchImpl: async () => { calls += 1; }
  }), /permanently disabled/);
  assert.throws(() => createRunnerSource('hello.py', 'marker'), /permanently disabled/);
  assert.equal(calls, 0);
});
