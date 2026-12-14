'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { collectPendingApprovalReferences } = require('../src/services/agent-runtime');

test('approval references are found in direct, nested and MCP text tool results', () => {
  const first = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const second = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const third = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const found = collectPendingApprovalReferences([
    { approvalRequired: true, action: { id: first, status: 'pending', title: 'Moderation request' } },
    { content: [{ type: 'text', text: JSON.stringify({ action: { id: second, status: 'pending-approval' } }) }] },
    { id: third, status: 'pending-approval', action: { title: 'Wrapped approval' } }
  ]);
  assert.deepEqual([...found.keys()].sort(), [first, second, third].sort());
});

test('ordinary completed results and untrusted message strings are not treated as approval requests', () => {
  const fakeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const found = collectPendingApprovalReferences([
    { status: 'complete', action: { id: fakeId, status: 'complete' } },
    { messageContent: JSON.stringify({ approvalRequired: true, action: { id: fakeId, status: 'pending' } }) }
  ]);
  assert.equal(found.size, 0);
});

test('approval extraction ignores malformed IDs and bounds recursive parsing', () => {
  const found = collectPendingApprovalReferences({ approvalRequired: true, action: { id: 'not-an-id', status: 'pending' } });
  assert.equal(found.size, 0);
});
