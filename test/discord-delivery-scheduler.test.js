'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createDiscordDeliveryScheduler } = require('../src/services/discord-delivery-scheduler');

const GUILD = '12345678901234567';
const CHANNEL = '22345678901234567';

function fixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-delivery-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let time = options.now ?? 100000;
  const sent = [];
  const discordService = {
    getChannelInfo: async ({ channelId }) => ({ id: channelId, guildId: GUILD, name: 'general' }),
    sendMessage: async input => {
      sent.push({ type: 'message', ...input });
      return { id: String(70000000000000000 + sent.length), url: 'https://discord.com/channels/' + GUILD + '/' + CHANNEL + '/' + (70000000000000000 + sent.length) };
    },
    sendAttachment: async input => {
      sent.push({ type: 'attachment', ...input });
      return { id: String(71000000000000000 + sent.length), url: 'https://discord.com/channels/' + GUILD + '/' + CHANNEL + '/' + (71000000000000000 + sent.length) };
    }
  };
  const codeWorkspace = {
    readFile: name => ({ name, content: 'pi digits sample', fileHash: crypto.createHash('sha256').update('pi digits sample').digest('hex') })
  };
  const scheduler = createDiscordDeliveryScheduler({
    storagePath: path.join(root, 'deliveries.json'), discordService, codeWorkspace,
    now: () => time, intervalMs: 100000
  });
  return { root, scheduler, sent, setTime: value => { time = value; }, getTime: () => time };
}

test('immediate delivery waits for owner approval and returns a confirmed Discord receipt', async t => {
  const f = fixture(t);
  const proposal = await f.scheduler.propose({ channelId: CHANNEL, content: 'Hi!', mode: 'immediate' });
  assert.equal(proposal.status, 'pending-approval');
  assert.equal(f.sent.length, 0);
  await f.scheduler.approve(proposal.id, { actor: 'owner', fireNow: true });
  const receipt = f.scheduler.get(proposal.id);
  assert.equal(receipt.status, 'sent');
  assert.ok(receipt.messageId);
  assert.match(receipt.messageUrl, /discord.com\/channels/);
  assert.equal(f.sent.length, 1);
});

test('scheduled delivery waits until its approved UTC instant and can be cancelled or rescheduled', async t => {
  const f = fixture(t);
  const dueAt = new Date(300000).toISOString();
  const proposal = await f.scheduler.propose({ channelId: CHANNEL, content: 'Timed hello', mode: 'scheduled', scheduledAt: dueAt });
  await f.scheduler.approve(proposal.id, { actor: 'owner' });
  assert.equal(f.scheduler.get(proposal.id).status, 'scheduled');
  await f.scheduler.tick();
  assert.equal(f.sent.length, 0);
  f.setTime(300000);
  await f.scheduler.tick();
  assert.equal(f.scheduler.get(proposal.id).status, 'sent');
  assert.equal(f.sent.length, 1);

  const later = await f.scheduler.propose({ channelId: CHANNEL, content: 'Cancel me', mode: 'scheduled', scheduledAt: new Date(500000).toISOString() });
  await f.scheduler.approve(later.id);
  f.scheduler.reschedule(later.id, new Date(600000).toISOString());
  assert.equal(f.scheduler.get(later.id).scheduledAt, new Date(600000).toISOString());
  f.scheduler.cancel(later.id);
  assert.equal(f.scheduler.get(later.id).status, 'cancelled');
});

test('an explicit owner go signal releases a scheduled or restart-armed delivery immediately', async t => {
  const f = fixture(t);
  const scheduled = await f.scheduler.propose({ channelId: CHANNEL, content: 'Hold this until I say go', mode: 'scheduled', scheduledAt: new Date(300000).toISOString() });
  await f.scheduler.approve(scheduled.id, { actor: 'owner' });
  assert.equal(f.scheduler.get(scheduled.id).status, 'scheduled');
  const released = await f.scheduler.fireNow(scheduled.id, { actor: 'owner-signal' });
  assert.equal(released.status, 'sent');
  assert.equal(f.sent[0].content, 'Hold this until I say go');

  const opener = await f.scheduler.propose({ channelId: CHANNEL, content: 'A one-time hello after restart', mode: 'restart-opener' });
  await f.scheduler.approve(opener.id, { actor: 'owner' });
  assert.equal(f.scheduler.get(opener.id).status, 'armed-for-restart');
  const sent = await f.scheduler.fireNow(opener.id, { actor: 'owner-signal' });
  assert.equal(sent.status, 'awaiting-reply');
  assert.equal(f.sent.length, 2);
  await assert.rejects(() => f.scheduler.fireNow(opener.id, { actor: 'owner-signal' }), /Only a pending, scheduled or restart-armed delivery/);
});

test('one-shot opener sends once and closes on the first human reply without creating follow-up work', async t => {
  const f = fixture(t);
  const proposal = await f.scheduler.propose({ channelId: CHANNEL, content: 'Anyone around?', mode: 'opener' });
  await assert.rejects(f.scheduler.propose({ channelId: CHANNEL, content: 'Another opener', mode: 'opener' }), /already has an active or uncertain one-shot opener/);
  await f.scheduler.approve(proposal.id);
  assert.equal(f.scheduler.get(proposal.id).status, 'awaiting-reply');
  assert.equal(f.sent.length, 1);
  assert.equal(f.scheduler.observeMessage({ channelId: CHANNEL, authorIsBot: true, messageId: '33333333333333333' }), null);
  assert.equal(f.scheduler.observeMessage({ channelId: CHANNEL, authorAllowed: false, messageId: '33333333333333334' }), null);
  const reply = f.scheduler.observeMessage({ channelId: CHANNEL, authorIsBot: false, messageId: '44444444444444444', createdAt: new Date(f.getTime() + 1).toISOString() });
  assert.equal(reply.status, 'replied');
  await f.scheduler.tick();
  assert.equal(f.sent.length, 1);
  assert.equal(f.scheduler.getStatus().scheduled, 0);
  const next = await f.scheduler.propose({ channelId: CHANNEL, content: 'A fresh opener later', mode: 'opener' });
  assert.equal(next.status, 'pending-approval');
});


test('restart opener remains armed until the next process start, then posts only once', async t => {
  const f = fixture(t);
  const proposal = await f.scheduler.propose({ channelId: CHANNEL, content: 'Hello after restart', mode: 'restart-opener' });
  await f.scheduler.approve(proposal.id, { actor: 'owner' });
  assert.equal(f.scheduler.get(proposal.id).status, 'armed-for-restart');
  assert.equal(f.sent.length, 0);
  assert.equal(f.scheduler.getStatus().armedForRestart, 1);
  f.scheduler.start();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(f.scheduler.get(proposal.id).status, 'awaiting-reply');
  assert.equal(f.sent.length, 1);
  f.scheduler.close();
});

test('restart opener observes replies and closes cleanly when its reply window expires', async t => {
  const f = fixture(t);
  const proposal = await f.scheduler.propose({ channelId: CHANNEL, content: 'Hello after restart', mode: 'restart-opener' });
  await f.scheduler.approve(proposal.id);
  f.scheduler.start();
  await new Promise(resolve => setTimeout(resolve, 10));
  const sent = f.scheduler.get(proposal.id);
  assert.equal(sent.status, 'awaiting-reply');
  assert.ok(sent.replyDeadline, 'restart openers must have a finite reply deadline');
  const reply = f.scheduler.observeMessage({
    channelId: CHANNEL, authorIsBot: false, messageId: '44444444444444444',
    createdAt: new Date(f.getTime() + 1).toISOString()
  });
  assert.equal(reply.status, 'replied');
  f.scheduler.close();

  const second = fixture(t);
  const pending = await second.scheduler.propose({ channelId: CHANNEL, content: 'One more hello', mode: 'restart-opener' });
  await second.scheduler.approve(pending.id);
  second.scheduler.start();
  await new Promise(resolve => setTimeout(resolve, 10));
  const deadline = Date.parse(second.scheduler.get(pending.id).replyDeadline);
  second.setTime(deadline + 1);
  await second.scheduler.tick();
  assert.equal(second.scheduler.get(pending.id).status, 'closed-no-reply');
  second.scheduler.close();
});

test('Code workspace attachments are hash-checked and sent as files after owner approval', async t => {
  const f = fixture(t);
  const proposal = await f.scheduler.propose({ channelId: CHANNEL, fileName: 'pi_100000.txt', mode: 'immediate' });
  await f.scheduler.approve(proposal.id, { actor: 'owner' });
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].type, 'attachment');
  assert.equal(f.sent[0].name, 'pi_100000.txt');
  assert.equal(f.scheduler.get(proposal.id).status, 'sent');
});

test('a process restart never retries a delivery whose Discord outcome was in flight', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-delivery-restore-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const storagePath = path.join(root, 'deliveries.json');
  fs.writeFileSync(storagePath, JSON.stringify({
    schemaVersion: 1,
    items: [{
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', mode: 'immediate', status: 'sending',
      channelId: CHANNEL, guildId: GUILD, content: 'Possibly already sent',
      scheduledAtMs: 100000, createdAtMs: 90000, expiresAtMs: 900000
    }]
  }));
  const sent = [];
  const scheduler = createDiscordDeliveryScheduler({
    storagePath,
    discordService: {
      getChannelInfo: async () => ({ guildId: GUILD, name: 'general' }),
      sendMessage: async input => { sent.push(input); return { id: '55555555555555555' }; }
    },
    now: () => 100000
  });
  assert.equal(scheduler.get('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa').status, 'delivery-unknown');
  assert.equal(sent.length, 0);
  scheduler.close();
});


test('delivery proposal idempotency prevents duplicate queue entries and conflicting reuse', async t => {
  const f = fixture(t);
  const first = await f.scheduler.propose({ channelId: CHANNEL, content: 'Same request', mode: 'immediate' }, { client: 'companion', idempotencyKey: 'test-key-1' });
  const duplicate = await f.scheduler.propose({ channelId: CHANNEL, content: 'Same request', mode: 'immediate' }, { client: 'companion', idempotencyKey: 'test-key-1' });
  assert.equal(duplicate.id, first.id);
  assert.equal(f.scheduler.list().length, 1);
  await assert.rejects(f.scheduler.propose({ channelId: CHANNEL, content: 'Different request', mode: 'immediate' }, { client: 'companion', idempotencyKey: 'test-key-1' }), /different delivery/);
});

test('idempotent one-shot opener retries return the existing proposal instead of conflicting', async t => {
  const f = fixture(t);
  const first = await f.scheduler.propose(
    { channelId: CHANNEL, content: 'Anyone around?', mode: 'opener' },
    { client: 'companion', idempotencyKey: 'opener-key-123' }
  );
  const duplicate = await f.scheduler.propose(
    { channelId: CHANNEL, content: 'Anyone around?', mode: 'opener' },
    { client: 'companion', idempotencyKey: 'opener-key-123' }
  );
  assert.equal(duplicate.id, first.id);
  assert.equal(f.scheduler.list().length, 1);
});


test('owner can resolve an uncertain opener only after checking Discord, without an automatic retry', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-delivery-unknown-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let sends = 0;
  const scheduler = createDiscordDeliveryScheduler({
    storagePath: path.join(root, 'deliveries.json'),
    discordService: {
      getChannelInfo: async () => ({ guildId: GUILD, name: 'general' }),
      sendMessage: async () => { sends += 1; throw new Error('connection reset after request'); }
    },
    now: () => 100000
  });
  const proposal = await scheduler.propose({ channelId: CHANNEL, content: 'Opener', mode: 'opener' });
  await scheduler.approve(proposal.id);
  assert.equal(scheduler.get(proposal.id).status, 'delivery-unknown');
  assert.equal(sends, 1);
  const resolved = scheduler.resolveUnknown(proposal.id, {
    sent: true, messageId: '82345678901234567',
    messageUrl: 'https://discord.com/channels/' + GUILD + '/' + CHANNEL + '/82345678901234567',
    actor: 'owner'
  });
  assert.equal(resolved.status, 'awaiting-reply');
  assert.equal(sends, 1);
  assert.throws(() => scheduler.resolveUnknown(proposal.id, { sent: false }), /delivery-unknown/);
  scheduler.close();
});

test('invalid channel, ambiguous payload and excessive schedule windows are rejected', async t => {
  const f = fixture(t);
  await assert.rejects(f.scheduler.propose({ channelId: 'bad', content: 'Hi' }), /valid Discord ID/);
  await assert.rejects(f.scheduler.propose({ channelId: CHANNEL, content: 'Hi', fileName: 'pi.txt' }), /either message content or one Code workspace file/);
  await assert.rejects(f.scheduler.propose({ channelId: CHANNEL, content: 'Hi', mode: 'scheduled', scheduledAt: new Date(f.getTime() + 31 * 86400000).toISOString() }), /30 days ahead/);
  await assert.rejects(f.scheduler.propose({ channelId: CHANNEL, content: 'Hi', mode: 'scheduled', scheduledAt: '2026-12-14T18:00:00' }), /explicit Z or UTC offset/);
});
