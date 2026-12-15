'use strict';

const DISABLED_REASON = 'Code execution is permanently disabled by Aster autonomy policy. Code files may be created, edited, deleted and shared as attachments, but never executed locally or remotely.';

function getRemotePythonConfig() {
  return { available: false, sandbox: null, reason: DISABLED_REASON, externalProcessing: false };
}

function createRunnerSource() {
  throw new Error(DISABLED_REASON);
}

async function runRemotePythonFile() {
  throw new Error(DISABLED_REASON);
}

module.exports = { getRemotePythonConfig, runRemotePythonFile, createRunnerSource };
