'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { createMuseBridge, normalizeCode } = require('../src/services/muse-bridge');
const { createMuseGateway } = require('../src/services/muse-gateway');
const { TOOL_MAP, resetMuseAgentChatLimiter } = require('../src/services/muse-mcp-tools');
const { createAgentConversationStore } = require('../src/services/agent-conversation-store');
const { createDiscordService } = require('../src/services/discord-service');
const { diagnoseTransport, serveOn, serveOff } = require('../src/services/muse-diagnostics');

const GUILD_ID = '12345678901234567';
const OTHER_GUILD_ID = '22345678901234567';
const CHANNEL_ID = '23456789012345678';
const OTHER_CHANNEL_ID = '33456789012345678';
const OWNER_ID = '45678901234567890';
const ROOT = path.join(__dirname, '..');

function tempBridge(now) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-muse-1365-'));
  const storagePath = path.join(root, 'muse-bridge.json');
  return { root, storagePath, bridge: createMuseBridge({ storagePath, ...(now ? { now } : {}) }) };
}

test('promotion normalisation: dashes, case, whitespace and look-alikes', () => {
  assert.equal(normalizeCode(' abcd-efgh ijkl '), 'ABCDEFGH1JK1');
  assert.equal(normalizeCode('O0I1L1'), '001111');
  for (const variant of ['lower', 'spaces', 'nodashes', 'lookalikes']) {
    const { bridge } = tempBridge();
    const { code } = bridge.startPairing({ guildId: GUILD_ID });
    let presented = code;
    if (variant === 'lower') presented = code.toLowerCase();
    if (variant === 'spaces') presented = '  ' + code.replaceAll('-', ' ') + ' ';
    if (variant === 'nodashes') presented = code.replaceAll('-', '');
    if (variant === 'lookalikes') presented = code.replaceAll('0', 'O').replaceAll('1', 'L');
    const auth = bridge.authenticate(presented);
    assert.equal(auth?.guildId, GUILD_ID, variant + ' promotes');
    // The same variant keeps working as the stored credential.
    assert.equal(bridge.authenticate(presented)?.guildId, GUILD_ID, variant + ' credential persists');
    assert.equal(bridge.status().authDiagnostics.lastFailureReason, null);
  }
});

test('auth diagnostics record every failure category secret-free', async () => {
  let now = 1000000;
  const { bridge, storagePath } = tempBridge(() => now);

  // no_pairing_active
  assert.equal(bridge.authenticate('A'.repeat(20)), null);
  assert.equal(bridge.status().authDiagnostics.lastFailureReason, 'no_pairing_active');

  // malformed_token
  assert.equal(bridge.authenticate('not a token!!'), null);
  assert.equal(bridge.status().authDiagnostics.lastFailureReason, 'malformed_token');
  assert.equal(bridge.authenticate(''), null);
  assert.equal(bridge.status().authDiagnostics.lastFailureReason, 'malformed_token');

  // mismatch + attempts remaining, then lock after 5 bearer mismatches
  bridge.startPairing({ guildId: GUILD_ID });
  assert.equal(bridge.status().authDiagnostics.pairingAttemptsRemaining, 5);
  assert.equal(bridge.authenticate('B'.repeat(20)), null);
  let diagnostics = bridge.status().authDiagnostics;
  assert.equal(diagnostics.lastFailureReason, 'mismatch');
  assert.equal(diagnostics.pairingAttemptsRemaining, 4);
  for (let attempt = 0; attempt < 4; attempt += 1) bridge.authenticate('B'.repeat(20));
  assert.equal(bridge.status().pairingActive, false, 'pairing locks after 5 mismatches');
  assert.equal(bridge.status().authDiagnostics.pairingAttemptsRemaining, null);

  // expired
  bridge.startPairing({ guildId: GUILD_ID });
  now += 6 * 60 * 1000;
  assert.equal(bridge.authenticate('C'.repeat(20)), null);
  assert.equal(bridge.status().authDiagnostics.lastFailureReason, 'expired');
  assert.equal(bridge.status().pairingActive, false);

  // revoked
  const pairing = bridge.startPairing({ guildId: GUILD_ID });
  const issued = bridge.redeemPairing({ code: pairing.code });
  assert.ok(bridge.authenticate(issued.token));
  bridge.revoke();
  assert.equal(bridge.authenticate(issued.token), null);
  assert.equal(bridge.status().authDiagnostics.lastFailureReason, 'revoked');

  // paused (valid credential, kill switch) via the gateway
  const second = bridge.startPairing({ guildId: GUILD_ID });
  const credential = bridge.redeemPairing({ code: second.code });
  bridge.setPaused({ all: true });
  const gateway = createMuseGateway({
    bridge, client: null, ownerId: OWNER_ID,
    apiCall: async () => ({ ok: true }), services: {}
  });
  const blocked = await gateway.handleHttp({
    method: 'POST',
    authorization: 'Bearer ' + credential.token,
    body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'aster_health', arguments: {} } }
  });
  assert.equal(blocked.body.result.isError, true);
  diagnostics = bridge.status().authDiagnostics;
  assert.equal(diagnostics.lastFailureReason, 'paused');
  assert.ok(diagnostics.failureCount >= 8);
  assert.ok(diagnostics.lastSuccessAt);

  // Malformed Authorization header is recorded; missing header is not.
  const before = bridge.status().authDiagnostics.failureCount;
  await gateway.handleHttp({ method: 'POST', authorization: 'Basic abc', body: { jsonrpc: '2.0', id: 2, method: 'ping' } });
  assert.equal(bridge.status().authDiagnostics.lastFailureReason, 'malformed_token');
  await gateway.handleHttp({ method: 'POST', authorization: '', body: { jsonrpc: '2.0', id: 3, method: 'ping' } });
  assert.equal(bridge.status().authDiagnostics.failureCount, before + 1);

  // Nothing secret-shaped was persisted.
  const stored = fs.readFileSync(storagePath, 'utf8');
  assert.ok(!stored.includes(credential.token));
  assert.ok(!stored.includes(second.code.replaceAll('-', '')));
});

test('pre-diagnostics state file and live credential keep working', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-muse-1365-compat-'));
  const storagePath = path.join(root, 'muse-bridge.json');
  const code = 'ABCD-EFGH-JKMN-PQRS-TVWX';
  // Shape written by 1.3.6.4: promoted pairing-code credential, no diagnostics.
  fs.writeFileSync(storagePath, JSON.stringify({
    version: 1,
    guildId: GUILD_ID,
    pairing: null,
    credential: {
      tokenHash: crypto.createHash('sha256').update('pairing-code:' + normalizeCode(code)).digest('hex'),
      clientName: 'Muse', guildId: GUILD_ID,
      createdAt: '2026-12-21T13:04:22.000Z', lastUsedAt: null
    },
    pausedWrites: false, pausedAll: false, revokedAt: null, audit: [], idempotency: {}
  }));
  const bridge = createMuseBridge({ storagePath });
  assert.equal(bridge.authenticate(code.toLowerCase())?.guildId, GUILD_ID);
  const status = bridge.status();
  assert.equal(status.paired, true);
  assert.equal(status.authDiagnostics.lastFailureReason, null);
  assert.ok(status.authDiagnostics.lastSuccessAt);
});

function agentChatCtx({ respond }) {
  resetMuseAgentChatLimiter();
  const store = createAgentConversationStore({});
  const channels = new Map([
    [CHANNEL_ID, { id: CHANNEL_ID, guildId: GUILD_ID }],
    [OTHER_CHANNEL_ID, { id: OTHER_CHANNEL_ID, guildId: OTHER_GUILD_ID }]
  ]);
  return {
    store,
    ctx: {
      guildId: GUILD_ID,
      ownerId: OWNER_ID,
      client: { channels: { cache: channels, fetch: async (id) => channels.get(id) || null } },
      services: { agentRuntime: { respond }, agentConversationStore: store },
      api: async () => { throw new Error('agent chat must not use the REST proxy'); }
    }
  };
}

test('aster_agent_chat: reply, session continuity, reset, guild-locked guard', async () => {
  const seen = [];
  const { ctx, store } = agentChatCtx({
    respond: async (input) => {
      seen.push(input);
      // Aster tries to act in another guild while replying: guard must block.
      let guardError = null;
      try { await input.toolCallGuard('aster_send_message', { channelId: OTHER_CHANNEL_ID, content: 'x' }); }
      catch (error) { guardError = error.message; }
      await input.toolCallGuard('aster_send_message', { channelId: CHANNEL_ID, content: 'x' });
      return {
        status: 'complete',
        text: 'hello from Aster (guard: ' + (guardError ? 'blocked' : 'FAILED') + ')',
        modelInfo: { model: 'test-model' }, toolCalls: 1, pendingApprovals: []
      };
    }
  });
  const tool = TOOL_MAP.get('aster_agent_chat');
  assert.equal(tool.write, true, 'agent chat counts as a write for pause/audit');

  const first = await tool.run({ message: 'hi Aster', sessionId: 'sweep' }, ctx);
  assert.equal(first.status, 'complete');
  assert.match(first.reply, /guard: blocked/);
  assert.equal(first.sessionId, 'sweep');
  assert.match(seen[0].message, /Message from Muse via the Muse bridge/);

  const second = await tool.run({ message: 'again', sessionId: 'sweep' }, ctx);
  assert.equal(second.status, 'complete');
  assert.equal(seen[1].conversation.length, 2, 'prior user+assistant turns are supplied');
  assert.equal(seen[1].conversation[0].content, 'hi Aster', 'stored user content is the original message');

  await tool.run({ message: 'fresh', sessionId: 'sweep', resetSession: true }, ctx);
  assert.equal(seen[2].conversation.length, 0, 'resetSession clears continuity');

  const saved = store.get({ guildId: GUILD_ID, channelId: 'muse-sweep', userId: OWNER_ID });
  assert.equal(saved.length, 2);
  assert.equal(saved[0].source, 'muse-bridge');

  await assert.rejects(tool.run({ message: 'x'.repeat(8001) }, ctx), /8,000/);
  await assert.rejects(tool.run({ message: 'hi', sessionId: 'bad session!' }, ctx), /sessionId/);
});

test('aster_agent_chat: unavailable runtime, failure and rate bound', async () => {
  const tool = TOOL_MAP.get('aster_agent_chat');
  const { ctx } = agentChatCtx({ respond: async () => ({ status: 'unavailable', reason: 'No model available.' }) });
  await assert.rejects(tool.run({ message: 'hi' }, ctx), /No model available/);

  const unavailable = { ...ctx, services: {} };
  resetMuseAgentChatLimiter();
  await assert.rejects(tool.run({ message: 'hi' }, unavailable), /unavailable/);

  // Rate bound: 30 accepted in the window, the 31st is rejected.
  const ok = agentChatCtx({ respond: async () => ({ status: 'complete', text: 'ok', modelInfo: null }) });
  ok.ctx.now = () => 5000000;
  for (let index = 0; index < 30; index += 1) await tool.run({ message: 'm' + index }, ok.ctx);
  await assert.rejects(tool.run({ message: 'one too many' }, ok.ctx), /rate limit/);
  resetMuseAgentChatLimiter();
});

test('aster_list_automod_rules reads the paired guild only', async () => {
  const tool = TOOL_MAP.get('aster_list_automod_rules');
  assert.equal(tool.write, false);
  let route = null;
  const result = await tool.run({}, {
    guildId: GUILD_ID,
    api: async (method, target) => { route = method + ' ' + target; return { guildId: GUILD_ID, rules: [] }; }
  });
  assert.equal(route, 'GET /api/v1/guilds/' + GUILD_ID + '/automod-rules');
  assert.deepEqual(result.rules, []);
});

test('discord service lists AutoMod rules with permission check', async () => {
  const rule = {
    id: '55555555555555555', name: 'Block scam links', eventType: 1, triggerType: 1,
    triggerMetadata: { keywordFilter: ['scam-link'], regexPatterns: [], allowList: [], presets: [], mentionTotalLimit: null },
    actions: [{ type: 1, metadata: { customMessage: 'Nope' } }, { type: 2, metadata: { channelId: CHANNEL_ID } }],
    enabled: true,
    exemptRoles: new Map([['66666666666666666', { id: '66666666666666666' }]]),
    exemptChannels: new Map(),
    creatorId: OWNER_ID
  };
  const guild = {
    id: GUILD_ID,
    members: { fetch: async () => ({ permissions: { has: () => true } }) },
    autoModerationRules: { fetch: async () => new Map([[rule.id, rule]]) }
  };
  const client = {
    isReady: () => true,
    user: { id: '99999999999999999' },
    guilds: { cache: new Map([[GUILD_ID, guild]]), fetch: async () => guild }
  };
  const service = createDiscordService({ client, config: {} });
  const listed = await service.listAutoModerationRules({ guildId: GUILD_ID });
  assert.equal(listed.rules.length, 1);
  assert.equal(listed.rules[0].name, 'Block scam links');
  assert.deepEqual(listed.rules[0].triggerMetadata.keywordFilter, ['scam-link']);
  assert.equal(listed.rules[0].actions[1].metadata.channelId, CHANNEL_ID);
  assert.deepEqual(listed.rules[0].exemptRoleIds, ['66666666666666666']);
  await assert.rejects(service.listAutoModerationRules({ guildId: OTHER_GUILD_ID }), /has not joined/);

  guild.members.fetch = async () => ({ permissions: { has: () => false } });
  await assert.rejects(service.listAutoModerationRules({ guildId: GUILD_ID }), /Manage Server/);
});

function fakeTailscaleExec(calls) {
  return (file, args) => {
    calls.push([file, ...args]);
    const joined = args.join(' ');
    if (joined.includes('status --json') && !joined.includes('serve')) {
      return { status: 0, stdout: JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'aster-phone.example.ts.net.' } }), stderr: '' };
    }
    if (joined.includes('serve status')) {
      return { status: 0, stdout: JSON.stringify({ TCP: { 443: { HTTPS: true } }, Web: { 'aster-phone.example.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:8790' } } } } }), stderr: '' };
    }
    return { status: 0, stdout: 'ok', stderr: '' };
  };
}

test('transport diagnostics walk the chain with next steps', () => {
  const calls = [];
  const report = diagnoseTransport({
    gateway: { enabled: true, reachable: false, paired: true, port: 8790 },
    allowedHosts: [],
    env: { PATH: '/fake/bin' },
    home: '/fake/home',
    exists: (candidate) => candidate === '/fake/bin/tailscale',
    exec: fakeTailscaleExec(calls)
  });
  const byId = Object.fromEntries(report.checks.map((check) => [check.id, check]));
  assert.equal(byId['gateway-enabled'].ok, true);
  assert.equal(byId['gateway-listening'].ok, false);
  assert.match(byId['gateway-listening'].next, /Start Aster/);
  assert.equal(byId['allowed-hosts'].ok, false);
  assert.match(byId['allowed-hosts'].next, /ASTER_MUSE_MCP_ALLOWED_HOSTS/);
  assert.equal(byId['tailscale-daemon'].ok, true);
  assert.equal(byId.serve.ok, true);
  assert.equal(report.daemon.dnsName, 'aster-phone.example.ts.net');
});

test('Serve On only ever proxies tailnet HTTPS to 127.0.0.1:8790; Serve Off removes it', async () => {
  const calls = [];
  const options = {
    env: { PATH: '/fake/bin' }, home: '/fake/home',
    exists: (candidate) => candidate === '/fake/bin/tailscale',
    exec: fakeTailscaleExec(calls)
  };
  const on = await serveOn(options);
  assert.equal(on.ok, true);
  assert.ok(calls.some((call) => call.join(' ') === '/fake/bin/tailscale serve --bg --https=443 http://127.0.0.1:8790'));
  assert.ok(!calls.flat().some((arg) => /funnel|8787|8788/i.test(String(arg))), 'never Funnel, never 8787/8788');
  assert.match(on.lines.join('\n'), /https:\/\/aster-phone\.example\.ts\.net\/mcp/);

  const off = serveOff(options);
  assert.equal(off.ok, true);
  assert.ok(calls.some((call) => call.join(' ') === '/fake/bin/tailscale serve --https=443 off'));

  const missing = await serveOn({ env: { PATH: '' }, home: '/nowhere', exists: () => false, exec: fakeTailscaleExec([]) });
  assert.equal(missing.ok, false);
  assert.match(missing.lines.join('\n'), /not found/);
});

test('Muse CLI status/test/serve surface diagnostics', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-muse-1365-cli-'));
  const fakeBin = path.join(dataDir, 'tailscale');
  fs.writeFileSync(fakeBin, [
    '#!/bin/sh',
    'case "$*" in',
    '  *"serve status"*) echo \'{"Web":{"h:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8790"}}}}}\' ;;',
    '  *"status --json"*) echo \'{"BackendState":"Running","Self":{"DNSName":"aster-phone.example.ts.net."}}\' ;;',
    '  *) echo ok ;;',
    'esac',
    ''
  ].join('\n'), { mode: 0o755 });
  const env = {
    ...process.env, ASTER_DATA_DIR: dataDir,
    ASTER_TAILSCALE_BIN: fakeBin,
    ASTER_MUSE_MCP_ALLOWED_HOSTS: 'aster-phone.example.ts.net',
    ASTER_MUSE_MCP_PORT: '18790'
  };
  const cli = (args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'aster-muse.js'), ...args],
    { cwd: ROOT, encoding: 'utf8', env });

  assert.equal(cli(['on']).status, 0);
  const status = cli(['status']);
  assert.equal(status.status, 0, status.stderr);
  assert.match(status.stdout, /Last auth failure: none recorded/);
  assert.match(status.stdout, /Allowed hosts: aster-phone\.example\.ts\.net/);
  assert.match(status.stdout, /Tailscale CLI: /);

  const serve = cli(['serve', 'status']);
  assert.equal(serve.status, 0, serve.stderr);
  assert.match(serve.stdout, /Transport|Serve status/);
  assert.match(serve.stdout, /Tailscale Serve to 127\.0\.0\.1:8790/);
  assert.match(serve.stdout, /https:\/\/aster-phone\.example\.ts\.net\/mcp/);

  const testRun = cli(['test']);
  assert.match(testRun.stdout, /Transport chain:/);
  assert.match(testRun.stdout, /Gateway listening/);
  assert.equal(testRun.status, 1, 'gateway not running in test env, diagnostics still printed');

  const badServe = cli(['serve', 'sideways']);
  assert.equal(badServe.status, 2);
  assert.match(badServe.stderr, /Usage: Muse Serve/);
});
