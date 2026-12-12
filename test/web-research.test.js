'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { htmlToText, parseRss, isPrivateAddress, assertPublicUrl } = require('../src/services/web-research');

test('web research strips executable and navigation content from HTML', () => {
  const text = htmlToText('<h1>Example</h1><script>alert(1)</script><nav>Menu</nav><p>Useful &amp; safe text.</p>');
  assert.match(text, /Example/);
  assert.match(text, /Useful & safe text\./);
  assert.doesNotMatch(text, /alert|Menu/);
});

test('web research blocks private and loopback IPv4/IPv6 addresses', () => {
  for (const address of ['127.0.0.1', '10.0.0.4', '192.168.1.2', '172.16.0.1', '169.254.1.1', '::1', 'fc00::1', 'fe80::1', '::ffff:7f00:1']) {
    assert.equal(isPrivateAddress(address), true, address);
  }
  for (const address of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) {
    assert.equal(isPrivateAddress(address), false, address);
  }
});

test('live news RSS parser extracts titles, dates and links', () => {
  const xml = '<rss><channel><item><title>Example headline</title><link>https://example.com/story</link><pubDate>Sat, 12 Dec 2026 12:00:00 GMT</pubDate><description>Short summary</description></item></channel></rss>';
  const items = parseRss(xml, 5);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Example headline');
  assert.equal(items[0].url, 'https://example.com/story');
  assert.match(items[0].publishedAt, /Sat, 12 Dec 2026/);
});

test('webpage reader rejects local and credential-bearing URLs before fetching', async () => {
  await assert.rejects(assertPublicUrl('http://127.0.0.1/'), /private and local network/i);
  await assert.rejects(assertPublicUrl('http://user:pass@example.com/'), /credentials/);
  await assert.rejects(assertPublicUrl('file:///etc/passwd'), /Only public HTTP and HTTPS/);
});
