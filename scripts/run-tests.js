'use strict';

// Runs the Node test suite, streaming output. In GitHub Actions, failing
// test names are also emitted as ::error:: annotations so the failing
// check identifies the test without needing the full log.
const { spawn } = require('node:child_process');

const child = spawn(process.execPath, ['--test', '--test-timeout=180000', ...process.argv.slice(2)], {
  stdio: ['ignore', 'pipe', 'pipe']
});
let output = '';
for (const stream of [child.stdout, child.stderr]) {
  stream.on('data', (chunk) => {
    const text = chunk.toString();
    output += text;
    (stream === child.stdout ? process.stdout : process.stderr).write(text);
  });
}
child.on('close', (code) => {
  if (code !== 0 && process.env.GITHUB_ACTIONS === 'true') {
    const lines = output.split(/\r?\n/).filter((line) => /^(not ok|✖)/.test(line) || /test timed out/i.test(line) || /^\s+(error|name|code):/.test(line));
    for (const line of lines.slice(0, 20)) {
      console.log('::error::' + line.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'));
    }
  }
  process.exit(code ?? 1);
});
