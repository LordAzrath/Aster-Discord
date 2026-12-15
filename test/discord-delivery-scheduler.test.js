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

test('immediate delivery executes autonomously and returns a confirmed Discord receipt', async t => {
  const f = fixture(t);
  const delivery = await f.scheduler.propose({ channelId: CHANNEL, content: 'Hi!', mode: 'immediate' });
  assert.equal(delivery.status, 'sent');
  assert.equal(f.sent.length, 1);
  assert.ok(delivery.messageId);
  assert.match(delivery.messageUrl, /discord.com\\/channels/);
  assert.equal(f.scheduler.getStatus().pendingApproval, 0);
});

test('scheduled delivery is armed automatically, fires at its UTC instant and can be cancelled or rescheduled', async t => {
  const f = fixture(t);
  const dueAt = new Date(300000).toISOString();
  const delivery = await f.scheduler.propose({ channelId: CHANNEL, content: 'Timed hello', mode: 'scheduled', scheduledAt: dueAt });
  assert.equal(delivery.status, 'scheduled');
  await f.scheduler.tick();
  assert.equal(f.sent.length, 0);
  f.setTime(300000);
  await f.scheduler.tick();
  assert.equal(f.scheduler.get(delivery.id).status, 'sent');
  assert.equal(f.sent.length, 1);

  const later = await f.scheduler.propose({ channelId: CHANNEL, content: 'Cancel me', mode: 'scheduled', scheduledAt: new Date(500000).toISOString() });
  assert.equal(later.status, 'scheduled');
  f.scheduler.reschedule(later.id, new Date(600000).toISOString());
  assert.equal(f.scheduler.get(later.id).scheduledAt, new Date(600000).toISOString());
  f.scheduler.cancel(later.id);
  assert.equal(f.scheduler.get(later.id).status, 'cancelled');
});

test('one-shot opener sends once and closes on the first human reply', async t => {
  const f = fixture(t);
  const opener = await f.scheduler.propose({ channelId: CHANNEL, content: 'Anyone around?', mode: 'opener' });
  assert.equal(opener.status, 'awaiting-reply');
  assert.equal(f.sent.length, 1);
  await assert.rejects(f.scheduler.propose({ channelId: CHANNEL, content: 'Another opener', mode: 'opener' }), /already has an active or uncertain one-shot opener/);
  assert.equal(f.scheduler.observeMessage({ channelId: CHANNEL, authorIsBot: true, messageId: '33333333333333333' }), null);
  assert.equal(f.scheduler.observeMessage({ channelId: CHANNEL, authorAllowed: false, messageId: '33333333333333334' }), null);
  const reply = f.scheduler.observeMessage({ channelId: CHANNEL, authorIsBot: false, messageId: '44444444444444444', createdAt: new Date(f.getTime() + 1).toISOString() });
  assert.equal(reply.status, 'replied');
  await f.scheduler.tick();
  assert.equal(f.sent.length, 1);
  const next = await f.scheduler.propose({ channelId: CHANNEL, content: 'A fresh opener later', mode: 'opener' });
  assert.equal(next.status, 'awaiting-reply');
});

test('restart opener arms autonomously and sends once on the next process start', async t => {
  const f = fixture(t);
  const opener = await f.scheduler.propose({ channelId: CHANNEL, content: 'Hello after restart', mode: 'restart-opener' });
  assert.equal(opener.status, 'armed-for-restart');
  assert.equal(f.sent.length, 0);
  assert.equal(f.scheduler.getStatus().armedForRestart, 1);
  f.scheduler.start();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(f.scheduler.get(opener.id).status, 'awaiting-reply');
  assert.equal(f.sent.length, 1);
  f.scheduler.close();
});

test('Code workspace attachments are delivered autonomously', async t => {
  const f = fixture(t);
  const delivery = await f.scheduler.propose({ channelId: CHANNEL, fileName: 'pi_100000.txt', mode: 'immediate' });
  assert.equal(delivery.status, 'sent');
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].type, 'attachment');
  assert.equal(f.sent[0].name, 'pi_100000.txt');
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

test('invalid channel, ambiguous payload and excessive schedule windows are rejected', async t => {
  const f = fixture(t);
  await assert.rejects(f.scheduler.propose({ channelId: 'bad', content: 'Hi' }), /valid Discord ID/);
  await assert.rejects(f.scheduler.propose({ channelId: CHANNEL, content: 'Hi', fileName: 'pi.txt' }), /either message content or one Code workspace file/);
  await assert.rejects(f.scheduler.propose({ channelId: CHANNEL, content: 'Hi', mode: 'scheduled', scheduledAt: new Date(f.getTime() + 31 * 86400000).toISOString() }), /30 days ahead/);
  await assert.rejects(f.scheduler.propose({ channelId: CHANNEL, content: 'Hi', mode: 'scheduled', scheduledAt: '2026-12-14T18:00:00' }), /explicit Z or UTC offset/);
});
